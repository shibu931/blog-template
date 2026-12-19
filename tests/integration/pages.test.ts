import { beforeEach, describe, expect, it } from "vitest";
import { plainTextToDocument } from "@/editor/document";
import {
  ContactMessages,
  deleteMessage,
  getMessage,
  listMessages,
  submitContactMessage,
  updateMessage,
} from "@/modules/messages";
import {
  confirmPageReviewed,
  createStarterPages,
  deletePage,
  getPageForEdit,
  getPublicPage,
  listLivePageLinks,
  listPages,
  listSitemapPages,
  MAX_PAGE_REVISIONS,
  PageRevisions,
  publishPage,
  restorePageRevision,
  savePage,
  unpublishPage,
} from "@/modules/pages";
import type { Actor } from "@/modules/rbac";
import { findRedirect, saveRedirect } from "@/modules/redirects";
import { addThemeMenuLink, getDraftTheme } from "@/modules/themes";
import { resetDatabases } from "../support/db";
import { makeActor, setupRbac } from "../support/factories";

const forbidden = { code: "FORBIDDEN" };
const doc = (text: string) => plainTextToDocument(text);
const admin = async (): Promise<Actor> => (await makeActor("admin")).actor;

async function newPage(actor: Actor, slug: string, extra: Record<string, unknown> = {}) {
  return savePage(actor, {
    title: slug[0]!.toUpperCase() + slug.slice(1),
    slug,
    body: doc(`About ${slug}.`),
    ...extra,
  });
}

describe("pages service", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
  });

  it("keeps drafts private, publishes at the root, and only admins manage pages", async () => {
    const a = await admin();
    const { id } = await newPage(a, "about");
    expect(await getPublicPage("about")).toBeNull();
    expect((await getPageForEdit(a, id)).status).toBe("draft");

    await publishPage(a, { id });
    const live = await getPublicPage("about");
    expect(live).toMatchObject({ slug: "about", title: "About", layout: "standard", contactForm: false });
    expect(await getPublicPage("ABOUT")).not.toBeNull();
    expect((await listSitemapPages()).map((p) => p.path)).toEqual(["/about"]);
    expect(await listLivePageLinks()).toEqual([{ title: "About", href: "/about" }]);

    const author = (await makeActor("author")).actor;
    await expect(listPages(author)).rejects.toMatchObject(forbidden);
    await expect(newPage(author, "mine")).rejects.toMatchObject(forbidden);
    await expect(publishPage(author, { id })).rejects.toMatchObject(forbidden);
  });

  it("refuses reserved and taken addresses and validates the body", async () => {
    const a = await admin();
    for (const slug of ["admin", "content", "search", "sign-in", "Not Valid"]) {
      await expect(newPage(a, slug)).rejects.toThrow();
    }
    await newPage(a, "about");
    await expect(newPage(a, "about")).rejects.toMatchObject({ fieldErrors: { slug: ["Choose another address."] } });
    await expect(
      savePage(a, { title: "Bad", slug: "bad", body: { type: "doc", content: [{ type: "script" }] } }),
    ).rejects.toThrow(/isn't valid/);
  });

  it("edits stay unpublished until publishing; stale saves are refused", async () => {
    const a = await admin();
    const { id, version } = await newPage(a, "about");
    await publishPage(a, { id });
    const current = await getPageForEdit(a, id);
    const saved = await savePage(a, {
      id,
      version: current.version,
      title: "About us",
      slug: "about",
      body: doc("New text."),
    });
    expect((await getPageForEdit(a, id)).status).toBe("changed");
    expect((await getPublicPage("about"))!.title).toBe("About");
    await expect(savePage(a, { id, version, title: "Old tab", slug: "about", body: doc("x") })).rejects.toMatchObject({
      code: "CONFLICT",
    });

    await publishPage(a, { id });
    expect((await getPublicPage("about"))!.title).toBe("About us");
    const page = await getPageForEdit(a, id);
    expect(page.status).toBe("published");
    expect(page.revisions.map((r) => r.revision)).toEqual([2, 1]);
    expect(saved.version).toBeGreaterThan(version);
  });

  it("moves the address on publish with a redirect, and restores old versions into the draft", async () => {
    const a = await admin();
    const { id } = await newPage(a, "about");
    await publishPage(a, { id });
    const v = (await getPageForEdit(a, id)).version;
    await savePage(a, { id, version: v, title: "Who we are", slug: "who-we-are", body: doc("Renamed.") });
    expect(await getPublicPage("about")).not.toBeNull(); // still live at the old address
    await publishPage(a, { id });
    expect(await getPublicPage("about")).toBeNull();
    expect(await getPublicPage("who-we-are")).not.toBeNull();
    expect(await findRedirect("/about")).toMatchObject({ to: "/who-we-are", type: 301 });

    await restorePageRevision(a, { id, revision: 1 });
    const restored = await getPageForEdit(a, id);
    expect(restored.draft.title).toBe("About");
    expect(restored.slug).toBe("about");
    expect((await getPublicPage("who-we-are"))!.title).toBe("Who we are");
  });

  it("a page wins over a manual redirect from its address; unpublish and delete clean up", async () => {
    const a = await admin();
    await saveRedirect(a, { from: "/team", to: "/content", type: 301, enabled: true });
    const { id } = await newPage(a, "team");
    await publishPage(a, { id });
    expect(await findRedirect("/team")).toBeNull();

    await unpublishPage(a, { id });
    expect(await getPublicPage("team")).toBeNull();
    expect((await getPageForEdit(a, id)).status).toBe("draft");
    await deletePage(a, { id });
    await expect(getPageForEdit(a, id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await PageRevisions().countDocuments({})).toBe(0);
  });

  it("keeps a bounded number of revisions", async () => {
    const a = await admin();
    const { id } = await newPage(a, "about");
    for (let i = 0; i < MAX_PAGE_REVISIONS + 2; i++) {
      const v = (await getPageForEdit(a, id)).version;
      await savePage(a, { id, version: v, title: `About ${i}`, slug: "about", body: doc(`Text ${i}.`) });
      await publishPage(a, { id });
    }
    const revisions = (await getPageForEdit(a, id)).revisions;
    expect(revisions).toHaveLength(MAX_PAGE_REVISIONS);
    expect(revisions[0]!.revision).toBe(MAX_PAGE_REVISIONS + 2);
  });

  it("creates starter drafts once; the privacy template needs confirming before publishing", async () => {
    const a = await admin();
    expect((await createStarterPages(a)).created).toEqual(["about", "contact", "privacy"]);
    expect((await createStarterPages(a)).created).toEqual([]);
    const pages = await listPages(a);
    const privacy = pages.find((p) => p.slug === "privacy")!;
    const contact = pages.find((p) => p.slug === "contact")!;
    expect(privacy.needsReview).toBe(true);
    expect((await getPageForEdit(a, contact.id)).draft.contactForm).toBe(true);
    await expect(publishPage(a, { id: privacy.id })).rejects.toThrow(/needs checking/);
    await confirmPageReviewed(a, { id: privacy.id });
    await publishPage(a, { id: privacy.id });
    expect((await getPublicPage("privacy"))!.title).toBe("Privacy policy");
  });

  it("adds a page link to the theme draft menu once", async () => {
    const a = await admin();
    expect(await addThemeMenuLink(a, "header", { label: "About", href: "/about" })).toEqual({ added: true });
    expect(await addThemeMenuLink(a, "header", { label: "About", href: "/about" })).toEqual({ added: false });
    expect(await addThemeMenuLink(a, "footer", { label: "About", href: "/about" })).toEqual({ added: true });
    const draft = await getDraftTheme(a);
    expect(draft.navigation.at(-1)).toEqual({ label: "About", href: "/about", children: [] });
    expect(draft.footer.links.at(-1)).toEqual({ label: "About", href: "/about" });
  });
});

describe("contact messages", () => {
  beforeEach(async () => {
    await resetDatabases();
    await setupRbac();
  });

  const message = (extra: Record<string, unknown> = {}) => ({
    name: "Ada",
    email: "Ada@Example.com",
    subject: "Hello",
    message: "I enjoyed the heron census piece.",
    page: "contact",
    startedAt: Date.now() - 60_000,
    ...extra,
  });

  async function contactPage(a: Actor, contactForm = true) {
    const { id } = await newPage(a, "contact", { contactForm });
    await publishPage(a, { id });
    return id;
  }

  it("accepts messages only for a published page with the form switched on", async () => {
    const a = await admin();
    await expect(submitContactMessage(message(), { ipHash: "h" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await contactPage(a, false);
    await expect(submitContactMessage(message(), { ipHash: "h" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("stores messages, drops honeypot hits silently and files likely spam separately", async () => {
    const a = await admin();
    await contactPage(a);
    await submitContactMessage(message(), { ipHash: "h" });
    await submitContactMessage(message({ website: "http://spam.example" }), { ipHash: "h" });
    await submitContactMessage(message({ startedAt: Date.now() - 500 }), { ipHash: "h" });
    await submitContactMessage(
      message({ message: "Deals http://a.example http://b.example http://c.example http://d.example" }),
      { ipHash: "h" },
    );
    expect(await ContactMessages().countDocuments({})).toBe(3);
    const inbox = await listMessages(a, "inbox");
    expect(inbox.items).toHaveLength(1);
    expect(inbox.items[0]).toMatchObject({ name: "Ada", email: "ada@example.com", status: "new" });
    const spam = await listMessages(a, "spam");
    expect(spam.items).toHaveLength(2);
    expect(await ContactMessages().countDocuments({ expireAt: { $exists: true } })).toBe(2);
    await expect(submitContactMessage(message({ message: "short" }), { ipHash: "h" })).rejects.toThrow();
  });

  it("lets readers of the inbox mark messages, and only managers archive or delete", async () => {
    const a = await admin();
    await contactPage(a);
    await submitContactMessage(message(), { ipHash: "h" });
    const [item] = (await listMessages(a, "inbox")).items;
    const id = item!.id;
    expect((await getMessage(a, { id })).status).toBe("new"); // reading has no side effects
    await updateMessage(a, { id, action: "read" });
    await updateMessage(a, { id, action: "archive" });
    expect((await listMessages(a, "inbox")).items).toHaveLength(0);
    expect((await listMessages(a, "archived")).items).toHaveLength(1);
    await updateMessage(a, { id, action: "spam" });
    await updateMessage(a, { id, action: "not-spam" });
    expect(await ContactMessages().countDocuments({ expireAt: { $exists: true } })).toBe(0);

    const moderator = (await makeActor("moderator")).actor;
    await expect(listMessages(moderator, "inbox")).rejects.toMatchObject(forbidden);
    await deleteMessage(a, { id });
    expect(await ContactMessages().countDocuments({})).toBe(0);
  });
});
