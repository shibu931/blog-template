import "server-only";
import { randomUUID } from "node:crypto";
import { logger } from "@/server/log/logger";
import { Jobs } from "./model";
import { getJobDefinition, type JobName, type JobPayloads } from "./registry";

/**
 * MongoDB-backed job queue (ARCHITECTURE.md §16.1).
 *
 * There is no long-running worker on Vercel. Jobs are drained by:
 *   - POST/GET /api/cron/tick (Vercel Cron daily + optional external pinger), and
 *   - `after()` callbacks that call `drainJobs` right after enqueueing urgent work.
 *
 * Claiming is a single atomic findOneAndUpdate, so concurrent drains never run the
 * same job twice at the same time. A job whose lease expires (crashed or timed-out
 * invocation) becomes claimable again. Handlers must therefore be idempotent.
 */

const DEFAULT_LEASE_MS = 60_000;
const MAX_BACKOFF_MS = 60 * 60_000;

export interface EnqueueOptions {
  runAt?: Date;
  /** While a job with this key is queued or running, enqueueing again returns the existing job. */
  dedupeKey?: string;
  maxAttempts?: number;
}

export async function enqueueJob<N extends JobName>(
  name: N,
  payload: JobPayloads[N],
  options: EnqueueOptions = {},
): Promise<{ id: string; deduplicated: boolean }> {
  let def = getJobDefinition(name);
  if (!def) {
    // Handlers are registered lazily so any process that enqueues work can also describe it.
    (await import("./handlers")).registerAllJobs();
    def = getJobDefinition(name);
  }
  if (!def) throw new Error(`Unknown job "${name}"`);
  const parsed = def.schema.parse(payload);

  try {
    const job = await Jobs().create({
      name,
      payload: parsed,
      runAt: options.runAt ?? new Date(),
      dedupeKey: options.dedupeKey ?? null,
      maxAttempts: options.maxAttempts ?? def.maxAttempts ?? 5,
    });
    return { id: job._id.toString(), deduplicated: false };
  } catch (err) {
    if (options.dedupeKey && isDuplicateKeyError(err)) {
      const existing = await Jobs()
        .findOne({ dedupeKey: options.dedupeKey, status: { $in: ["queued", "running"] } })
        .select({ _id: 1 })
        .lean();
      if (existing) return { id: existing._id.toString(), deduplicated: true };
    }
    throw err;
  }
}

/** Exponential backoff: 30 s, 60 s, 120 s, … capped at 1 h. */
export function backoffMs(attempt: number): number {
  return Math.min(30_000 * 2 ** Math.max(0, attempt - 1), MAX_BACKOFF_MS);
}

async function claimNext(workerId: string, now = new Date()) {
  return Jobs()
    .findOneAndUpdate(
      {
        $or: [
          { status: "queued", runAt: { $lte: now } },
          { status: "running", lockedUntil: { $lt: now } },
        ],
      },
      {
        $set: {
          status: "running",
          lockedBy: workerId,
          // Lease is refined per job type right after claiming (see runClaimed).
          lockedUntil: new Date(now.getTime() + DEFAULT_LEASE_MS),
        },
        $inc: { attempts: 1 },
      },
      { sort: { runAt: 1 }, returnDocument: "after" },
    )
    .lean();
}

type ClaimedJob = NonNullable<Awaited<ReturnType<typeof claimNext>>>;

async function runClaimed(job: ClaimedJob, workerId: string): Promise<"done" | "retry" | "dead"> {
  const id = job._id;
  const log = logger.child({ jobId: id.toString(), job: job.name, attempt: job.attempts });
  const def = getJobDefinition(job.name);

  if (!def) {
    log.error("no handler registered for job; marking dead");
    await Jobs().updateOne(
      { _id: id, lockedBy: workerId },
      {
        $set: {
          status: "dead",
          lastError: "No handler registered",
          finishedAt: new Date(),
          lockedBy: null,
          lockedUntil: null,
        },
      },
    );
    return "dead";
  }

  const leaseMs = def.leaseMs ?? DEFAULT_LEASE_MS;
  if (leaseMs !== DEFAULT_LEASE_MS) {
    await Jobs().updateOne({ _id: id, lockedBy: workerId }, { $set: { lockedUntil: new Date(Date.now() + leaseMs) } });
  }

  const signal = AbortSignal.timeout(leaseMs);
  try {
    const payload = def.schema.parse(job.payload);
    await def.handler(payload, { jobId: id.toString(), attempt: job.attempts, signal });
    // Only the current lease holder may complete the job.
    await Jobs().updateOne(
      { _id: id, lockedBy: workerId },
      { $set: { status: "done", finishedAt: new Date(), lockedBy: null, lockedUntil: null, lastError: null } },
    );
    log.info("job done");
    return "done";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const exhausted = job.attempts >= job.maxAttempts;
    await Jobs().updateOne(
      { _id: id, lockedBy: workerId },
      {
        $set: exhausted
          ? {
              status: "dead",
              lastError: message.slice(0, 2000),
              finishedAt: new Date(),
              lockedBy: null,
              lockedUntil: null,
            }
          : {
              status: "queued",
              lastError: message.slice(0, 2000),
              runAt: new Date(Date.now() + backoffMs(job.attempts)),
              lockedBy: null,
              lockedUntil: null,
            },
      },
    );
    log.error({ err, exhausted }, exhausted ? "job failed permanently" : "job failed; will retry");
    return exhausted ? "dead" : "retry";
  }
}

export interface DrainResult {
  processed: number;
  done: number;
  retried: number;
  dead: number;
  budgetExhausted: boolean;
}

/**
 * Run due jobs until none are left or the time budget is spent. Keep the budget well
 * under the function's maxDuration; a job started near the end may overrun it, in
 * which case its lease expires and another drain picks it up.
 */
export async function drainJobs(options: { budgetMs?: number; maxJobs?: number } = {}): Promise<DrainResult> {
  const budgetMs = options.budgetMs ?? 8_000;
  const maxJobs = options.maxJobs ?? 100;
  const workerId = randomUUID();
  const started = Date.now();
  const result: DrainResult = { processed: 0, done: 0, retried: 0, dead: 0, budgetExhausted: false };

  while (result.processed < maxJobs) {
    if (Date.now() - started >= budgetMs) {
      result.budgetExhausted = true;
      break;
    }
    const job = await claimNext(workerId);
    if (!job) break;
    const outcome = await runClaimed(job, workerId);
    result.processed++;
    if (outcome === "done") result.done++;
    else if (outcome === "retry") result.retried++;
    else result.dead++;
  }
  return result;
}

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && (err as { code: unknown }).code === 11000;
}
