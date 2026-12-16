import { connection } from "next/server";
import { pingDb } from "@/server/db/connections";

/**
 * Liveness/readiness probe. Public, so it reports only coarse status — no versions,
 * hostnames or error details.
 */
export async function GET(): Promise<Response> {
  await connection(); // always run at request time, never prerendered at build
  const [content, analytics] = await Promise.all([pingDb("content"), pingDb("analytics")]);
  const ok = content && analytics;
  return Response.json(
    {
      status: ok ? "ok" : "degraded",
      checks: { content: content ? "ok" : "fail", analytics: analytics ? "ok" : "fail" },
    },
    { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
