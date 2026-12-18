import "server-only";
import { Types, type ClientSession } from "mongoose";
import { collectHtmlBlocks, type PostDocument } from "@/editor/document";
import { prepareDocument } from "@/editor/validate";
import { recordAudit } from "@/modules/audit";
import { can, type Actor } from "@/modules/rbac";
import { recordMove, Redirects, removeRedirectsTo } from "@/modules/redirects";
import { withTransaction } from "@/server/db/transaction";
import { errors } from "@/server/errors";
import { PageRevisions, Pages } from "./model";
import {
  confirmReviewSchema,
  pageIdSchema,
  restorePageRevisionSchema,
  savePageSchema,
  STARTER_PAGES,
  type StarterPage,
} from "./schemas";
import type { PageAdminDTO, PageContent, PageListItem, PageStatus, PublicPageDTO } from "./shared";
import { starterContent } from "./starters";

/** Revisions kept per page; older ones are removed on publish. */
export const MAX_PAGE_REVISIONS = 20;

type PageDoc = {
  _id: Types.ObjectId;
  slug: string;
  liveSlug: string | null;
  draft: PageContent;
  live: PageContent | null;
  version: number;
  revisionCount: number;
  publishedAt: Date | null;
  liveUpdatedAt: Date | null;
  needsReview: boolean;
  starter: StarterPage | null;
  updatedAt: Date;
};

const requireManage = (actor: Actor) => {
  if (!can(actor, "page.manage")) throw errors.forbidden();
};
const requirePublish = (actor: Actor) => {
  if (!can(actor, "page.publish")) throw errors.forbidden();
};

const sameContent = (a: PageContent, b: PageContent) => JSON.stringify(a) === JSON.stringify(b);

function statusOf(doc: PageDoc): PageStatus {
  if (!doc.live) return "draft";
  return doc.liveSlug === doc.slug && sameContent(doc.draft, doc.live) ? "published" : "changed";
}

/** Stored content in a fixed key order (so comparing drafts with live copies is meaningful). */
function normalizeContent(c: PageContent): PageContent {
  return {
    title: c.title,
    body: c.body,
    layout: c.layout,
    contactForm: !!c.contactForm,
    seoTitle: c.seoTitle ?? "",
    seoDescription: c.seoDescription ?? "",
    noindex: !!c.noindex,
  };
}

async function loadPage(id: string, session?: ClientSession): Promise<PageDoc> {
  if (!Types.ObjectId.isValid(id)) throw errors.notFound("Page not found.");
  const doc = await Pages()
    .findById(id)
    .session(session ?? null)
    .lean<PageDoc>();
  if (!doc) throw errors.notFound("Page not found.");
  return { ...doc, draft: normalizeContent(doc.draft), live: doc.live ? normalizeContent(doc.live) : null };
}

/** Another page already uses (or is published at) this address. */
async function slugTaken(slug: string, exceptId?: Types.ObjectId): Promise<boolean> {
  const filter: Record<string, unknown> = { $or: [{ slug }, { liveSlug: slug }] };
  if (exceptId) filter._id = { $ne: exceptId };
  return !!(await Pages().exists(filter));
}

async function toAdminDTO(doc: PageDoc): Promise<PageAdminDTO> {
  const revisions = await PageRevisions()
    .find({ pageId: doc._id }, { revision: 1, slug: 1, "content.title": 1, publishedAt: 1 })
    .sort({ revision: -1 })
    .lean<{ revision: number; slug: string; content: { title: string }; publishedAt: Date }[]>();
  return {
    id: doc._id.toString(),
    version: doc.version,
    slug: doc.slug,
    liveSlug: doc.liveSlug,
    status: statusOf(doc),
    draft: doc.draft,
    publishedAt: doc.publishedAt?.toISOString() ?? null,
    updatedAt: doc.updatedAt.toISOString(),
    needsReview: doc.needsReview,
    starter: doc.starter,
    revisions: revisions.map((r) => ({
      revision: r.revision,
      title: r.content.title,
      slug: r.slug,
      publishedAt: r.publishedAt.toISOString(),
    })),
  };
}

export async function listPages(actor: Actor): Promise<PageListItem[]> {
  requireManage(actor);
  const docs = await Pages().find({}).sort({ "draft.title": 1 }).lean<PageDoc[]>();
  return docs.map((d) => {
    const doc = { ...d, draft: normalizeContent(d.draft), live: d.live ? normalizeContent(d.live) : null };
    return {
      id: doc._id.toString(),
      title: doc.draft.title,
      slug: doc.slug,
      liveSlug: doc.liveSlug,
      status: statusOf(doc),
      updatedAt: doc.updatedAt.toISOString(),
      needsReview: doc.needsReview,
    };
  });
}

export async function getPageForEdit(actor: Actor, id: string): Promise<PageAdminDTO> {
  requireManage(actor);
  return toAdminDTO(await loadPage(id));
}

/** Creates or updates the working copy. Never publishes. */
export async function savePage(actor: Actor, input: unknown): Promise<{ id: string; version: number }> {
  requireManage(actor);
  const data = savePageSchema.parse(input);
  const existing = data.id ? await loadPage(data.id) : null;
  if (existing && data.version !== undefined && data.version !== existing.version) throw errors.conflict();
  if (await slugTaken(data.slug, existing?._id)) {
    throw errors.validation("Another page already uses that address.", { slug: ["Choose another address."] });
  }
  const body: PostDocument = prepareDocument(data.body, {
    canHtmlBlock: can(actor, "post.htmlBlock"),
    existingHtml: existing ? collectHtmlBlocks(existing.draft.body) : [],
  });
  const draft = normalizeContent({
    title: data.title,
    body,
    layout: data.layout,
    contactForm: data.contactForm,
    seoTitle: data.seoTitle,
    seoDescription: data.seoDescription,
    noindex: data.noindex,
  });

  if (!existing) {
    const [created] = await Pages().create([
      { slug: data.slug, draft, version: 1, createdBy: actor.userId, updatedBy: actor.userId },
    ]);
    await recordAudit({ actor, action: "page.created", targetType: "page", targetId: created!._id.toString() });
    return { id: created!._id.toString(), version: 1 };
  }
  const res = await Pages().updateOne(
    { _id: existing._id, version: existing.version },
    { $set: { slug: data.slug, draft, updatedBy: actor.userId }, $inc: { version: 1 } },
  );
  if (res.modifiedCount === 0) throw errors.conflict();
  await recordAudit({ actor, action: "page.saved", targetType: "page", targetId: existing._id.toString() });
  return { id: existing._id.toString(), version: existing.version + 1 };
}

/** Publishes the working copy: it goes live at its address, and a revision is stored. */
export async function publishPage(actor: Actor, input: unknown): Promise<{ slug: string }> {
  requirePublish(actor);
  const { id } = pageIdSchema.parse(input);
  const result = await withTransaction(async (session) => {
    const doc = await loadPage(id, session);
    if (doc.needsReview) {
      throw errors.unprocessable(
        "This page is a template that needs checking by someone qualified. Confirm it was reviewed, then publish.",
      );
    }
    if (doc.draft.body.content.length === 0) throw errors.unprocessable("Add some content before publishing.");
    const now = new Date();
    const revision = doc.revisionCount + 1;
    if (doc.liveSlug && doc.liveSlug !== doc.slug) await recordMove(`/${doc.liveSlug}`, `/${doc.slug}`, session);
    // Real content now lives at this address: a redirect from it would never be used.
    await removeRedirectFrom(`/${doc.slug}`, session);
    await Pages().updateOne(
      { _id: doc._id },
      {
        $set: {
          live: doc.draft,
          liveSlug: doc.slug,
          liveUpdatedAt: now,
          publishedAt: doc.publishedAt ?? now,
          revisionCount: revision,
          updatedBy: actor.userId,
        },
        $inc: { version: 1 },
      },
      { session },
    );
    await PageRevisions().create(
      [{ pageId: doc._id, revision, slug: doc.slug, content: doc.draft, publishedAt: now, publishedBy: actor.userId }],
      { session },
    );
    await PageRevisions().deleteMany(
      { pageId: doc._id, revision: { $lte: revision - MAX_PAGE_REVISIONS } },
      { session },
    );
    await recordAudit(
      { actor, action: "page.published", targetType: "page", targetId: id, meta: { slug: doc.slug, revision } },
      session,
    );
    return { slug: doc.slug };
  });
  return result;
}

async function removeRedirectFrom(path: string, session: ClientSession): Promise<void> {
  await Redirects().deleteOne({ from: path }, { session });
}

/** Takes the page off the site; the working copy and revisions stay. */
export async function unpublishPage(actor: Actor, input: unknown): Promise<{ slug: string | null }> {
  requirePublish(actor);
  const { id } = pageIdSchema.parse(input);
  const doc = await loadPage(id);
  if (!doc.live) return { slug: null };
  await Pages().updateOne(
    { _id: doc._id },
    { $set: { live: null, liveSlug: null, liveUpdatedAt: null, updatedBy: actor.userId }, $inc: { version: 1 } },
  );
  await recordAudit({ actor, action: "page.unpublished", targetType: "page", targetId: id });
  return { slug: doc.liveSlug };
}

/** Deletes a page for good, with its revisions. Published pages need the publish permission. */
export async function deletePage(actor: Actor, input: unknown): Promise<{ slug: string | null }> {
  requireManage(actor);
  const { id } = pageIdSchema.parse(input);
  const doc = await loadPage(id);
  if (doc.live) requirePublish(actor);
  await withTransaction(async (session) => {
    await Pages().deleteOne({ _id: doc._id }, { session });
    await PageRevisions().deleteMany({ pageId: doc._id }, { session });
    if (doc.liveSlug) await removeRedirectsTo(`/${doc.liveSlug}`, session);
    await recordAudit(
      { actor, action: "page.deleted", targetType: "page", targetId: id, meta: { slug: doc.slug } },
      session,
    );
  });
  return { slug: doc.liveSlug };
}

/** Copies a published revision into the working copy (publish again to make it live). */
export async function restorePageRevision(actor: Actor, input: unknown): Promise<{ version: number }> {
  requireManage(actor);
  const { id, revision } = restorePageRevisionSchema.parse(input);
  const doc = await loadPage(id);
  const rev = await PageRevisions()
    .findOne({ pageId: doc._id, revision })
    .lean<{ content: PageContent; slug: string }>();
  if (!rev) throw errors.notFound("That revision no longer exists.");
  if (rev.slug !== doc.slug && (await slugTaken(rev.slug, doc._id))) {
    throw errors.conflict("Another page now uses this revision's address. Change it first.");
  }
  await Pages().updateOne(
    { _id: doc._id },
    { $set: { draft: normalizeContent(rev.content), slug: rev.slug, updatedBy: actor.userId }, $inc: { version: 1 } },
  );
  await recordAudit({ actor, action: "page.revision_restored", targetType: "page", targetId: id, meta: { revision } });
  return { version: doc.version + 1 };
}

/** The person publishing confirms a template page (privacy policy) was checked. */
export async function confirmPageReviewed(actor: Actor, input: unknown): Promise<void> {
  requirePublish(actor);
  const { id } = confirmReviewSchema.parse(input);
  const doc = await loadPage(id);
  await Pages().updateOne({ _id: doc._id }, { $set: { needsReview: false }, $inc: { version: 1 } });
  await recordAudit({ actor, action: "page.review_confirmed", targetType: "page", targetId: id });
}

/** Creates the About, Contact and Privacy drafts that don't exist yet (by address). */
export async function createStarterPages(actor: Actor): Promise<{ created: StarterPage[] }> {
  requireManage(actor);
  const created: StarterPage[] = [];
  for (const kind of STARTER_PAGES) {
    if (await slugTaken(kind)) continue;
    await Pages().create([
      {
        slug: kind,
        draft: starterContent(kind),
        version: 1,
        starter: kind,
        needsReview: kind === "privacy",
        createdBy: actor.userId,
        updatedBy: actor.userId,
      },
    ]);
    created.push(kind);
  }
  if (created.length > 0) {
    await recordAudit({ actor, action: "page.starters_created", targetType: "page", meta: { created } });
  }
  return { created };
}

/** A published page's title and address (for menus). */
export async function getLivePageLink(actor: Actor, id: string): Promise<{ title: string; href: string }> {
  requireManage(actor);
  const doc = await loadPage(id);
  if (!doc.live || !doc.liveSlug) throw errors.unprocessable("Publish the page first.");
  return { title: doc.live.title, href: `/${doc.liveSlug}` };
}

// ---------- public ----------

/** The published page at `/slug`, or null. Never returns working copies. */
export async function getPublicPage(slug: string): Promise<PublicPageDTO | null> {
  const clean = slug.toLowerCase();
  if (!/^[a-z0-9-]{1,80}$/.test(clean)) return null;
  const doc = await Pages()
    .findOne({ liveSlug: clean, live: { $ne: null } }, { liveSlug: 1, live: 1, publishedAt: 1, liveUpdatedAt: 1 })
    .lean<Pick<PageDoc, "liveSlug" | "live" | "publishedAt" | "liveUpdatedAt">>();
  if (!doc?.live || !doc.liveSlug) return null;
  return {
    ...normalizeContent(doc.live),
    slug: doc.liveSlug,
    publishedAt: (doc.publishedAt ?? new Date(0)).toISOString(),
    updatedAt: (doc.liveUpdatedAt ?? doc.publishedAt ?? new Date(0)).toISOString(),
  };
}

/** Published, indexable pages for the sitemap. */
export async function listSitemapPages(): Promise<{ path: string; updatedAt: Date }[]> {
  const docs = await Pages()
    .find({ liveSlug: { $type: "string" }, "live.noindex": { $ne: true } }, { liveSlug: 1, liveUpdatedAt: 1 })
    .lean<{ liveSlug: string; liveUpdatedAt: Date | null }[]>();
  return docs.map((d) => ({ path: `/${d.liveSlug}`, updatedAt: d.liveUpdatedAt ?? new Date(0) }));
}

/** Published pages with a title, for pickers (e.g. menus and homepage sections). */
export async function listLivePageLinks(): Promise<{ title: string; href: string }[]> {
  const docs = await Pages()
    .find({ liveSlug: { $type: "string" } }, { liveSlug: 1, "live.title": 1 })
    .sort({ "live.title": 1 })
    .lean<{ liveSlug: string; live: { title: string } }[]>();
  return docs.map((d) => ({ title: d.live.title, href: `/${d.liveSlug}` }));
}

/** True when a published page lives at `/slug` (pages win over redirects). */
export async function pageExistsAt(slug: string): Promise<boolean> {
  return !!(await Pages().exists({ liveSlug: slug.toLowerCase() }));
}
