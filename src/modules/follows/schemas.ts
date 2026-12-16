import { z } from "zod";

export const followSchema = z.object({ authorId: z.string().regex(/^[a-f0-9]{24}$/, "Invalid id.") });

export interface FollowedAuthorDTO {
  authorId: string;
  slug: string;
  displayName: string;
  verified: boolean;
  followedAt: string;
}
