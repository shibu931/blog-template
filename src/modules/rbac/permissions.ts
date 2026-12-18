/**
 * Permission catalog — the single source of truth for what can be granted.
 *
 * Pure data (no server imports) so client components can use the `Permission` type and
 * labels, e.g. to hide navigation. Hiding UI is cosmetic: every permission is enforced on
 * the server (see ARCHITECTURE.md §5.2).
 *
 * `.own` / `.any` pairs are refined by resource policies (ownership, state); holding
 * `post.update.own` does not by itself allow editing a particular post.
 * `npm run seed` copies this catalog into the `permissions` collection for display.
 */
export const PERMISSIONS = {
  // Posts
  "post.create": { group: "Content", label: "Create posts" },
  "post.read.own": { group: "Content", label: "View own unpublished posts" },
  "post.read.any": { group: "Content", label: "View any unpublished post" },
  "post.update.own": { group: "Content", label: "Edit own posts" },
  "post.update.any": { group: "Content", label: "Edit any post" },
  "post.submit": { group: "Content", label: "Submit posts for review" },
  "post.review": { group: "Content", label: "Review submitted posts" },
  "post.publish.own": { group: "Content", label: "Publish own posts without review" },
  "post.publish.any": { group: "Content", label: "Publish any post" },
  "post.schedule": { group: "Content", label: "Schedule publication" },
  "post.delete.own": { group: "Content", label: "Delete own drafts" },
  "post.delete.any": { group: "Content", label: "Delete any post" },
  "post.revision.restore": { group: "Content", label: "Restore revisions" },
  "post.htmlBlock": { group: "Content", label: "Insert custom HTML blocks" },
  "category.manage": { group: "Content", label: "Manage categories" },
  "tag.manage": { group: "Content", label: "Manage tags" },

  // Pages and messages
  "page.manage": { group: "Pages", label: "Create and edit pages" },
  "page.publish": { group: "Pages", label: "Publish, unpublish and delete pages" },
  "message.read": { group: "Pages", label: "Read contact form messages" },
  "message.manage": { group: "Pages", label: "Archive and delete contact form messages" },

  // Media
  "media.upload": { group: "Media", label: "Upload media" },
  "media.manage.own": { group: "Media", label: "Manage own media" },
  "media.manage.any": { group: "Media", label: "Manage all media" },

  // Comments & engagement
  "comment.create": { group: "Engagement", label: "Comment" },
  "comment.reply.ownPosts": { group: "Engagement", label: "Reply as author on own posts" },
  "comment.moderate": { group: "Engagement", label: "Moderate comments" },
  "reaction.create": { group: "Engagement", label: "Like and bookmark" },
  "report.create": { group: "Engagement", label: "Report content" },

  // Moderation
  "moderation.queue": { group: "Moderation", label: "View moderation queue" },
  "moderation.decide": { group: "Moderation", label: "Approve, reject, flag, suspend content" },
  "moderation.rules.manage": { group: "Moderation", label: "Configure moderation rules" },

  // Analytics
  "analytics.site": { group: "Analytics", label: "View site analytics" },
  "analytics.author.own": { group: "Analytics", label: "View own author analytics" },
  "analytics.author.any": { group: "Analytics", label: "View any author's analytics" },
  "analytics.post.own": { group: "Analytics", label: "View own post analytics" },
  "analytics.post.any": { group: "Analytics", label: "View any post's analytics" },

  // People
  "user.read": { group: "People", label: "View users" },
  "user.manage": { group: "People", label: "Manage users of lower rank" },
  "user.suspend": { group: "People", label: "Suspend users of lower rank" },
  "author.manage": { group: "People", label: "Manage authors" },
  "author.verify": { group: "People", label: "Verify authors" },
  "admin.manage": { group: "People", label: "Create and manage administrators" },
  "role.manage": { group: "People", label: "Manage roles and permissions" },

  // Site
  "dashboard.access": { group: "Site", label: "Open the admin dashboard" },
  "seo.manage": { group: "Site", label: "Manage SEO" },
  "redirect.manage": { group: "Site", label: "Manage redirects" },
  "theme.edit": { group: "Site", label: "Edit theme drafts" },
  "theme.publish": { group: "Site", label: "Publish themes" },
  "settings.site": { group: "Site", label: "Manage site settings" },
  "settings.system": { group: "Site", label: "Manage system settings" },
  "audit.read": { group: "Site", label: "Read audit logs" },
  "transaction.manage": { group: "Site", label: "Manage transactions (optional module)" },
  "importer.manage": { group: "Site", label: "Import stories from archived or authorized sites" },
} as const satisfies Record<string, { group: string; label: string }>;

export type Permission = keyof typeof PERMISSIONS;

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

/** Permissions only a Super Admin may hold or grant. */
export const SUPER_ADMIN_ONLY: readonly Permission[] = [
  "settings.system",
  "role.manage",
  "admin.manage",
  "importer.manage",
];

export function isPermission(value: string): value is Permission {
  return Object.hasOwn(PERMISSIONS, value);
}
