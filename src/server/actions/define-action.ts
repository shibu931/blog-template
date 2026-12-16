import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import { getAuth, getRequestMeta, type AuthContext, type RequestMeta } from "@/modules/auth";
import type { Permission } from "@/modules/rbac";
import { errors, isExpectedError, toActionError, type ActionResult } from "@/server/errors";
import { requestLogger } from "@/server/log/logger";
import { enforceRateLimit } from "@/server/rate-limit";

/**
 * The only way to define a Server Action (ARCHITECTURE.md §10).
 *
 * Every Server Action is a public POST endpoint, so this wrapper makes the security steps
 * impossible to forget:
 *   1. rate limit (per IP, or per user for authenticated actions)
 *   2. authenticate + authorize according to `access` (declared explicitly, no default)
 *   3. validate input with Zod (the same schema the client form uses)
 *   4. run the handler (business logic lives in module services)
 *   5. map errors to a client-safe ActionResult; Next.js control flow (redirect,
 *      notFound) is re-thrown, unexpected errors are logged with the request id.
 *
 * Resource-level checks (ownership, rank, state) belong in services/policies; `access`
 * is the coarse gate.
 */
export type ActionAccess = { public: true } | { authenticated: true } | { permissions: [Permission, ...Permission[]] };

type ActorFor<A extends ActionAccess> = A extends { public: true } ? AuthContext | null : AuthContext;

export interface ActionContext<I, A extends ActionAccess> {
  input: I;
  auth: ActorFor<A>;
  meta: RequestMeta;
}

export interface ActionDefinition<S extends z.ZodType, A extends ActionAccess, R> {
  /** Stable name, used in logs and rate-limit keys. */
  name: string;
  input: S;
  access: A;
  rateLimit?: { limit: number; windowMs: number };
  handler: (ctx: ActionContext<z.output<S>, A>) => Promise<R>;
}

export const ACTION_MARKER = Symbol.for("blog-cms.defineAction");

/** Input parameter is optional when the schema accepts `undefined`. */
type ActionArgs<S extends z.ZodType> = undefined extends z.input<S> ? [input?: z.input<S>] : [input: z.input<S>];

export type DefinedAction<S extends z.ZodType, R> = ((...args: ActionArgs<S>) => Promise<ActionResult<R>>) & {
  [ACTION_MARKER]: string;
};

export function defineAction<S extends z.ZodType, A extends ActionAccess, R>(
  def: ActionDefinition<S, A, R>,
): DefinedAction<S, R> {
  const action = async (...args: ActionArgs<S>): Promise<ActionResult<R>> => {
    const rawInput = args[0];
    const meta = await getRequestMeta();
    const log = requestLogger(meta.requestId, { action: def.name });
    try {
      const auth = await getAuth();

      if (def.rateLimit) {
        const subject = auth ? `u:${auth.actor.userId}` : `ip:${meta.ipHash ?? "unknown"}`;
        await enforceRateLimit(`action:${def.name}:${subject}`, def.rateLimit);
      }

      if (!("public" in def.access)) {
        if (!auth) throw errors.unauthenticated();
        if ("permissions" in def.access && !def.access.permissions.every((p) => auth.actor.permissions.has(p))) {
          throw errors.forbidden();
        }
      }

      const input = def.input.parse(rawInput) as z.output<S>;
      const data = await def.handler({ input, auth: auth as ActorFor<A>, meta });
      return { ok: true, data };
    } catch (err) {
      unstable_rethrow(err);
      if (!isExpectedError(err)) log.error({ err }, "server action failed");
      return { ok: false, error: toActionError(err) };
    }
  };
  return Object.assign(action, { [ACTION_MARKER]: def.name });
}

export function isDefinedAction(value: unknown): boolean {
  return typeof value === "function" && ACTION_MARKER in value;
}
