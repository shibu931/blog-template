import "server-only";
import { Types } from "mongoose";
import { z } from "zod";
import { recordAudit } from "@/modules/audit";
import { can, type Actor } from "@/modules/rbac";
import { withTransaction } from "@/server/db/transaction";
import { errors } from "@/server/errors";
import { Redirects } from "./model";
import { normalizePath, planRedirect } from "./rules";

/** Redirect manager (Phase 11): CRUD with loop/chain protection, all behind `redirect.manage`. */

export const redirectInputSchema = z.object({
  from: z.string().trim().min(1).max(512),
  to: z.string().trim().min(1).max(512),
  type: z.union([z.literal(301), z.literal(302)]).default(301),
  enabled: z.boolean().default(true),
});
export type RedirectInput = z.infer<typeof redirectInputSchema>;

export interface RedirectDTO {
  id: string;
  from: string;
  to: string;
  type: 301 | 302;
  source: "manual" | "slug_change" | "import";
  hits: number;
  lastHitAt: string | null;
  enabled: boolean;
  updatedAt: string;
}

type Row = {
  _id: Types.ObjectId;
  from: string;
  to: string;
  type: 301 | 302;
  source: RedirectDTO["source"];
  hits: number;
  lastHitAt: Date | null;
  enabled: boolean;
  updatedAt: Date;
};

const toDTO = (r: Row): RedirectDTO => ({
  id: r._id.toString(),
  from: r.from,
  to: r.to,
  type: r.type,
  source: r.source,
  hits: r.hits,
  lastHitAt: r.lastHitAt?.toISOString() ?? null,
  enabled: r.enabled,
  updatedAt: r.updatedAt.toISOString(),
});

function guard(actor: Actor): void {
  if (!can(actor, "redirect.manage")) throw errors.forbidden();
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function listRedirects(
  actor: Actor,
  query: { q?: string; page?: number; pageSize?: number } = {},
): Promise<{ items: RedirectDTO[]; total: number; page: number; pageSize: number }> {
  guard(actor);
  const pageSize = Math.min(Math.max(query.pageSize ?? 25, 1), 100);
  const page = Math.max(query.page ?? 1, 1);
  const q = query.q?.trim().slice(0, 100);
  const filter = q
    ? { $or: [{ from: new RegExp(escapeRegex(q.toLowerCase())) }, { to: new RegExp(escapeRegex(q), "i") }] }
    : {};
  const [rows, total] = await Promise.all([
    Redirects()
      .find(filter)
      .sort({ updatedAt: -1, _id: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean<Row[]>(),
    Redirects().countDocuments(filter),
  ]);
  return { items: rows.map(toDTO), total, page, pageSize };
}

async function table(excludeId?: string): Promise<Map<string, string>> {
  const rows = await Redirects()
    .find(excludeId ? { _id: { $ne: excludeId } } : {}, { from: 1, to: 1 })
    .lean<{ from: string; to: string }[]>();
  return new Map(rows.map((r) => [r.from, r.to]));
}

export async function saveRedirect(actor: Actor, input: RedirectInput, id?: string): Promise<RedirectDTO> {
  guard(actor);
  if (id && !Types.ObjectId.isValid(id)) throw errors.notFound("Redirect not found.");
  const plan = planRedirect(await table(id), input.from, input.to);
  if (!plan.ok) throw errors.validation(plan.reason, { to: [plan.reason] });
  const from = normalizePath(input.from);

  return withTransaction(async (session) => {
    const clash = await Redirects().findOne({ from, ...(id ? { _id: { $ne: id } } : {}) }, { _id: 1 }, { session });
    if (clash) throw errors.conflict("A redirect from that address already exists.");
    let row: Row | null;
    if (id) {
      row = await Redirects()
        .findOneAndUpdate(
          { _id: id },
          { $set: { from, to: plan.to, type: input.type, enabled: input.enabled } },
          { returnDocument: "after", session },
        )
        .lean<Row>();
      if (!row) throw errors.notFound("Redirect not found.");
    } else {
      const [created] = await Redirects().create(
        [{ from, to: plan.to, type: input.type, enabled: input.enabled, source: "manual" }],
        { session },
      );
      row = created!.toObject() as Row;
    }
    if (plan.repoint.length > 0) {
      await Redirects().updateMany({ from: { $in: plan.repoint } }, { $set: { to: plan.to } }, { session });
    }
    await recordAudit(
      {
        actor,
        action: id ? "redirect.update" : "redirect.create",
        targetType: "redirect",
        targetId: row._id.toString(),
        meta: { from, to: plan.to, type: input.type },
      },
      session,
    );
    return toDTO(row);
  });
}

export async function deleteRedirect(actor: Actor, id: string): Promise<void> {
  guard(actor);
  if (!Types.ObjectId.isValid(id)) throw errors.notFound("Redirect not found.");
  await withTransaction(async (session) => {
    const row = await Redirects().findOneAndDelete({ _id: id }, { session }).lean<Row>();
    if (!row) throw errors.notFound("Redirect not found.");
    await recordAudit(
      { actor, action: "redirect.delete", targetType: "redirect", targetId: id, meta: { from: row.from, to: row.to } },
      session,
    );
  });
}

/** Public resolution of any path; counts the hit. */
export async function resolveRedirect(path: string): Promise<{ to: string; type: 301 | 302 } | null> {
  const doc = await Redirects()
    .findOneAndUpdate(
      { from: normalizePath(path), enabled: true },
      { $inc: { hits: 1 }, $set: { lastHitAt: new Date() } },
      { projection: { to: 1, type: 1 } },
    )
    .lean<{ to: string; type: 301 | 302 }>();
  return doc ? { to: doc.to, type: doc.type } : null;
}
