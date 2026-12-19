import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { spamReasonFor } from "@/modules/messages/service";
import { contactMessageSchema } from "@/modules/messages/shared";
import { pageSlugSchema, RESERVED_PAGE_SLUGS } from "@/modules/pages/schemas";
import { starterContent } from "@/modules/pages/starters";

/** First URL segments the app serves: folders under src/app, looking inside route groups. */
function topLevelRoutes(dir = "src/app"): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith("(")) out.push(...topLevelRoutes(`${dir}/${entry.name}`));
    else if (!entry.name.startsWith("[") && !entry.name.startsWith("_")) out.push(entry.name);
  }
  return out;
}

describe("page addresses", () => {
  it("reserves every top-level route of the app", () => {
    const routes = topLevelRoutes();
    expect(routes).toContain("content");
    expect(routes).toContain("sign-in");
    for (const route of routes) expect(RESERVED_PAGE_SLUGS).toContain(route);
  });

  it("accepts simple lowercase addresses only", () => {
    expect(pageSlugSchema.parse(" About ")).toBe("about");
    expect(pageSlugSchema.safeParse("privacy-policy").success).toBe(true);
    for (const bad of ["admin", "content", "a/b", "../x", "a--b", "-a", "", "x".repeat(81), "über"]) {
      expect(pageSlugSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("starter pages are valid documents, the contact page has the form", () => {
    for (const kind of ["about", "contact", "privacy"] as const) {
      const c = starterContent(kind);
      expect(c.body.content.length).toBeGreaterThan(1);
      expect(c.contactForm).toBe(kind === "contact");
    }
    expect(JSON.stringify(starterContent("privacy").body)).toContain("[email address]");
  });
});

describe("contact form checks", () => {
  const base = { name: "Ada", subject: "", message: "Hello there, nice site." };

  it("flags instant submissions and link-heavy text", () => {
    expect(spamReasonFor(base, 60_000)).toBe("");
    expect(spamReasonFor(base, null)).toBe("");
    expect(spamReasonFor(base, 800)).toMatch(/faster/);
    expect(spamReasonFor({ ...base, message: "a https://x b https://y c www.z d http://w e" }, 60_000)).toMatch(
      /links/,
    );
    expect(spamReasonFor({ ...base, message: '<a href="x">cheap</a> hello there' }, 60_000)).toMatch(/markup/);
  });

  it("validates the message", () => {
    const ok = { ...base, email: "a@b.co", page: "contact" };
    expect(contactMessageSchema.safeParse(ok).success).toBe(true);
    expect(contactMessageSchema.safeParse({ ...ok, email: "nope" }).success).toBe(false);
    expect(contactMessageSchema.safeParse({ ...ok, message: "hi" }).success).toBe(false);
    expect(contactMessageSchema.safeParse({ ...ok, message: "x".repeat(5001) }).success).toBe(false);
    expect(contactMessageSchema.safeParse({ ...ok, page: "../admin" }).success).toBe(false);
  });
});
