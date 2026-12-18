import type { Permission } from "@/modules/rbac/shared";

/**
 * Admin navigation. An item is shown when the actor holds ANY of `anyOf`; the target page
 * enforces its own permission regardless (hiding links is cosmetic).
 * Only pages that exist are listed: later phases add content, media, moderation, etc.
 */
export type NavIcon =
  | "overview"
  | "users"
  | "audit"
  | "settings"
  | "notifications"
  | "posts"
  | "categories"
  | "tags"
  | "authors"
  | "writing"
  | "media"
  | "comments"
  | "moderation"
  | "analytics"
  | "seo"
  | "redirects"
  | "importer"
  | "theme"
  | "pages"
  | "messages";

export interface NavItem {
  title: string;
  href: string;
  icon: NavIcon;
  anyOf: Permission[];
  /** Extra words for the command menu. */
  keywords?: string[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const ADMIN_NAV: NavGroup[] = [
  {
    label: "General",
    items: [
      {
        title: "Overview",
        href: "/admin",
        icon: "overview",
        anyOf: ["dashboard.access"],
        keywords: ["home", "dashboard"],
      },
      {
        title: "Notifications",
        href: "/admin/notifications",
        icon: "notifications",
        anyOf: ["dashboard.access"],
        keywords: ["inbox", "alerts"],
      },
    ],
  },
  {
    label: "Content",
    items: [
      {
        title: "Posts",
        href: "/admin/posts",
        icon: "posts",
        anyOf: ["post.read.own", "post.read.any", "post.update.any", "post.publish.any"],
        keywords: ["articles", "drafts", "review", "publish"],
      },
      {
        title: "Pages",
        href: "/admin/pages",
        icon: "pages",
        anyOf: ["page.manage"],
        keywords: ["about", "contact", "privacy", "static"],
      },
      {
        title: "Messages",
        href: "/admin/messages",
        icon: "messages",
        anyOf: ["message.read"],
        keywords: ["contact", "inbox", "form"],
      },
      {
        title: "Categories",
        href: "/admin/categories",
        icon: "categories",
        anyOf: ["category.manage"],
        keywords: ["sections", "taxonomy"],
      },
      {
        title: "My writing",
        href: "/admin/author",
        icon: "writing",
        anyOf: ["post.create"],
        keywords: ["author dashboard", "my posts", "stats"],
      },
      {
        title: "Comments",
        href: "/admin/comments",
        icon: "comments",
        anyOf: ["comment.moderate"],
        keywords: ["moderation", "replies", "spam"],
      },
      {
        title: "Moderation",
        href: "/admin/moderation",
        icon: "moderation",
        anyOf: ["moderation.queue"],
        keywords: ["review", "spam", "reports", "flagged"],
      },
      {
        title: "Media",
        href: "/admin/media",
        icon: "media",
        anyOf: ["media.manage.own", "media.manage.any"],
        keywords: ["images", "uploads", "library"],
      },
      { title: "Tags", href: "/admin/tags", icon: "tags", anyOf: ["tag.manage"], keywords: ["labels", "taxonomy"] },
      {
        title: "Story Importer",
        href: "/admin/importer",
        icon: "importer",
        // Super Admin only: no other role holds importer.manage.
        anyOf: ["importer.manage"],
        keywords: ["import", "wayback", "archive", "scrape"],
      },
    ],
  },
  {
    label: "Insights",
    items: [
      {
        title: "Analytics",
        href: "/admin/analytics",
        icon: "analytics",
        anyOf: ["analytics.site"],
        keywords: ["traffic", "visitors", "pageviews", "stats"],
      },
      {
        title: "SEO",
        href: "/admin/seo",
        icon: "seo",
        anyOf: ["seo.manage"],
        keywords: ["sitemap", "robots", "links", "structured"],
      },
    ],
  },
  {
    label: "People",
    items: [
      { title: "Users", href: "/admin/users", icon: "users", anyOf: ["user.read"], keywords: ["accounts", "roles"] },
      {
        title: "Authors",
        href: "/admin/authors",
        icon: "authors",
        anyOf: ["author.manage"],
        keywords: ["writers", "verify", "profiles"],
      },
    ],
  },
  {
    label: "Site",
    items: [
      {
        title: "Theme",
        href: "/admin/theme",
        icon: "theme",
        anyOf: ["theme.edit"],
        keywords: ["appearance", "design", "colors", "homepage", "menu"],
      },
      {
        title: "Redirects",
        href: "/admin/redirects",
        icon: "redirects",
        anyOf: ["redirect.manage"],
        keywords: ["301", "moved"],
      },
      {
        title: "Settings",
        href: "/admin/settings",
        icon: "settings",
        anyOf: ["settings.site"],
        keywords: ["registration"],
      },
      {
        title: "Audit log",
        href: "/admin/audit-log",
        icon: "audit",
        anyOf: ["audit.read"],
        keywords: ["history", "activity"],
      },
    ],
  },
];

/** The navigation visible to someone holding `permissions`, without empty groups. */
export function visibleNav(permissions: ReadonlySet<Permission>, nav: NavGroup[] = ADMIN_NAV): NavGroup[] {
  return nav
    .map((group) => ({ ...group, items: group.items.filter((item) => item.anyOf.some((p) => permissions.has(p))) }))
    .filter((group) => group.items.length > 0);
}

/** Sub-pages that are not in the navigation but have a fixed name. */
const SUBPAGE_TITLES: Record<string, string> = {
  new: "New",
  revisions: "Revisions",
  history: "Import history",
  sources: "Source profiles",
  compare: "Compare",
  preview: "Site preview",
};

const listed = (groups: NavGroup[], href: string) => groups.some((g) => g.items.some((i) => i.href === href));

/**
 * Title for a path segment, for breadcrumbs. Unknown segments (ids) get null. With the
 * viewer's filtered `nav`, nothing below a section they cannot see is named either.
 */
export function segmentTitle(href: string, nav: NavGroup[] = ADMIN_NAV): string | null {
  const section = href.split("/").slice(0, 3).join("/");
  if (listed(ADMIN_NAV, section) && !listed(nav, section)) return null;
  for (const group of nav) for (const item of group.items) if (item.href === href) return item.title;
  const last = href.slice(href.lastIndexOf("/") + 1);
  return SUBPAGE_TITLES[last] ?? null;
}
