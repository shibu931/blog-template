import { draftMode } from "next/headers";
import { NextResponse } from "next/server";
import { env } from "@/env";
import { getAuth } from "@/modules/auth";
import { can } from "@/modules/rbac";

/**
 * Turns theme preview on or off for the current browser. Enabling needs `theme.edit`;
 * with preview on, the public site renders the unpublished draft for that user only
 * (the frame re-checks the permission on every request). Disabling needs nothing.
 */
export async function GET(request: Request) {
  const mode = new URL(request.url).searchParams.get("mode");
  const draft = await draftMode();
  const base = env().APP_URL;
  if (mode === "off") {
    draft.disable();
    return NextResponse.redirect(new URL("/", base));
  }
  const auth = await getAuth();
  if (!auth || !can(auth.actor, "theme.edit")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  draft.enable();
  return NextResponse.redirect(new URL("/", base));
}
