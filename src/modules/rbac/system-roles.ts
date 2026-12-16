import { ALL_PERMISSIONS, SUPER_ADMIN_ONLY, type Permission } from "./permissions";

/**
 * System roles seeded into the `roles` collection (ARCHITECTURE.md §5.2 matrix).
 * At runtime, roles are read from the database; this file is the seed and the reference
 * for tests. System roles cannot be deleted, and their key and rank cannot change.
 *
 * Rank decides who may manage whom: an actor may only manage users whose role rank is
 * strictly lower than their own (Super Admin excepted).
 */
export const SYSTEM_ROLE_KEYS = ["super_admin", "admin", "moderator", "author", "user"] as const;
export type SystemRoleKey = (typeof SYSTEM_ROLE_KEYS)[number];

export interface RoleDefinition {
  key: string;
  name: string;
  description: string;
  rank: number;
  permissions: Permission[];
  isSystem: boolean;
}

const USER: Permission[] = ["comment.create", "reaction.create", "report.create"];

const AUTHOR: Permission[] = [
  ...USER,
  "dashboard.access",
  "post.create",
  "post.read.own",
  "post.update.own",
  "post.submit",
  "post.delete.own",
  "media.upload",
  "media.manage.own",
  "comment.reply.ownPosts",
  "analytics.author.own",
  "analytics.post.own",
];

const MODERATOR: Permission[] = [
  ...USER,
  "dashboard.access",
  "post.read.any",
  "post.review",
  "comment.moderate",
  "moderation.queue",
  "moderation.decide",
];

const ADMIN: Permission[] = ALL_PERMISSIONS.filter((p) => !SUPER_ADMIN_ONLY.includes(p));

export const SYSTEM_ROLES: Record<SystemRoleKey, RoleDefinition> = {
  super_admin: {
    key: "super_admin",
    name: "Super Admin",
    description: "Full access, including system settings, roles and administrators.",
    rank: 100,
    permissions: [...ALL_PERMISSIONS],
    isSystem: true,
  },
  admin: {
    key: "admin",
    name: "Admin",
    description: "Manages content, people below admin, moderation, analytics and site appearance.",
    rank: 80,
    permissions: ADMIN,
    isSystem: true,
  },
  moderator: {
    key: "moderator",
    name: "Moderator",
    description: "Reviews submissions, moderates comments and handles reported content.",
    rank: 60,
    permissions: MODERATOR,
    isSystem: true,
  },
  author: {
    key: "author",
    name: "Author",
    description: "Writes and submits articles and sees their own analytics.",
    rank: 40,
    permissions: AUTHOR,
    isSystem: true,
  },
  user: {
    key: "user",
    name: "Registered user",
    description: "Comments, likes, bookmarks and reports content.",
    rank: 10,
    permissions: USER,
    isSystem: true,
  },
};

/** Role given to self-registered accounts. */
export const DEFAULT_SIGNUP_ROLE: SystemRoleKey = "user";
