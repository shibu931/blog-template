/** Client-safe exports of the authors module. */
export * from "./schemas";

export interface AuthorProfileDTO {
  id: string;
  userId: string;
  slug: string;
  displayName: string;
  bio: string;
  expertise: string[];
  socials: Record<"website" | "twitter" | "github" | "linkedin" | "mastodon", string>;
  verified: boolean;
  verifiedAt: string | null;
  followerCount: number;
  status: "active" | "suspended";
  joinedAt: string;
}
