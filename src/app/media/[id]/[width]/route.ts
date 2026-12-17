import { connection } from "next/server";
import { readMediaVariant } from "@/modules/media";

/**
 * Public image delivery. Ids are unguessable and variants never change once written, so
 * responses are immutable. Responses are locked down (nosniff, sandboxed CSP) so a stored
 * object can never be interpreted as anything but an image.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string; width: string }> }) {
  await connection();
  const { id, width } = await ctx.params;
  const w = Number(width);
  if (!/^[a-f0-9]{24}$/.test(id) || !Number.isInteger(w) || w < 1 || w > 10_000) {
    return new Response("Not found", { status: 404 });
  }
  const found = await readMediaVariant(id, w);
  if (!found) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(found.bytes), {
    headers: {
      "Content-Type": found.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Length": String(found.bytes.byteLength),
    },
  });
}
