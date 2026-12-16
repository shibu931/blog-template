import { z } from "zod";
import { slugSchema } from "@/lib/slug";

const objectId = z.string().regex(/^[a-f0-9]{24}$/, "Invalid id.");

const socialUrl = z
  .string()
  .trim()
  .max(300)
  .default("")
  .refine((v) => {
    if (v === "") return true;
    try {
      const u = new URL(v);
      return u.protocol === "https:" || u.protocol === "http:";
    } catch {
      return false;
    }
  }, "Use a full http(s) address.");

export const SOCIAL_KEYS = ["website", "twitter", "github", "linkedin", "mastodon"] as const;
export type SocialKey = (typeof SOCIAL_KEYS)[number];

export const authorSocialsSchema = z.object({
  website: socialUrl,
  twitter: socialUrl,
  github: socialUrl,
  linkedin: socialUrl,
  mastodon: socialUrl,
});

export const MAX_EXPERTISE = 10;

/** The fields an author (or an admin on their behalf) may change. */
export const authorProfileSchema = z.object({
  displayName: z.string().trim().min(1, "Enter a display name.").max(80, "At most 80 characters."),
  slug: slugSchema,
  bio: z.string().trim().max(2000, "At most 2000 characters.").default(""),
  expertise: z
    .array(z.string().trim().min(1).max(40, "At most 40 characters."))
    .max(MAX_EXPERTISE, `At most ${MAX_EXPERTISE} topics.`)
    .default([]),
  socials: authorSocialsSchema.default({ website: "", twitter: "", github: "", linkedin: "", mastodon: "" }),
});
export type AuthorProfileInput = z.input<typeof authorProfileSchema>;

export const adminAuthorSchema = authorProfileSchema.extend({ id: objectId });
export const verifyAuthorSchema = z.object({ id: objectId, verified: z.boolean() });
export const followSchema = z.object({ authorId: objectId });

export const AUTHOR_SORT_FIELDS = ["displayName", "joinedAt", "followerCount"] as const;
export type AuthorSortField = (typeof AUTHOR_SORT_FIELDS)[number];
