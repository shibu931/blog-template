import { getAuth } from "@/modules/auth";
import type { PublicAuthorDTO } from "@/modules/authors";
import { isFollowing } from "@/modules/follows";
import { FollowButton } from "@/modules/follows/components/follow-button";

/** Reads the visitor (never cached) so the cached author data can be shared by everyone. */
export async function FollowControl({ author, nextPath }: { author: PublicAuthorDTO; nextPath: string }) {
  const auth = await getAuth();
  const following = auth ? await isFollowing(auth.actor, author.id) : false;
  return (
    <FollowButton
      authorId={author.id}
      authorName={author.displayName}
      initialFollowing={following}
      initialCount={author.followerCount}
      signedIn={!!auth}
      nextPath={nextPath}
      isSelf={auth?.actor.authorId === author.id}
    />
  );
}
