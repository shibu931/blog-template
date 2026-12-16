import "server-only";
import type { z } from "zod";

/**
 * Job type registry.
 *
 * Modules declare their job payload types by merging into `JobPayloads`:
 *
 *   declare module "@/server/jobs/registry" {
 *     interface JobPayloads { "posts.publishScheduled": { postId: string } }
 *   }
 *
 * and register a handler (with a Zod schema that re-validates the stored payload)
 * from their `jobs.ts`, which `src/server/jobs/handlers.ts` imports. Handlers must be
 * idempotent: a job can run more than once (lease expiry, retry after partial work).
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- extended via declaration merging
export interface JobPayloads {}

export type JobName = keyof JobPayloads & string;

export interface JobContext {
  jobId: string;
  attempt: number;
  /** Abort signal fired when the job's time budget is exhausted. */
  signal: AbortSignal;
}

export interface JobDefinition<N extends JobName = JobName> {
  name: N;
  schema: z.ZodType<JobPayloads[N]>;
  handler: (payload: JobPayloads[N], ctx: JobContext) => Promise<void>;
  /** Default retry limit for this job type. */
  maxAttempts?: number;
  /** Lease length; must exceed the handler's worst-case duration. Default 60 s. */
  leaseMs?: number;
}

const g = globalThis as unknown as { __jobRegistry?: Map<string, JobDefinition> };
const definitions: Map<string, JobDefinition> = (g.__jobRegistry ??= new Map());

export function registerJob<N extends JobName>(def: JobDefinition<N>): void {
  definitions.set(def.name, def as unknown as JobDefinition);
}

export function getJobDefinition(name: string): JobDefinition | undefined {
  return definitions.get(name);
}

/** Test helper. */
export function clearJobRegistryForTests(): void {
  definitions.clear();
}
