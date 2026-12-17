import { getAuth } from "@/modules/auth";
import { CommentsSection } from "@/modules/comments/components/comments-section";
import { ReactionBar } from "@/modules/reactions/components/reaction-bar";
import { can } from "@/modules/rbac";
import { getSettings } from "@/modules/settings";

/** Likes, bookmarks and comments. Reads the visitor, so it is never part of the cached article. */
export async function Engagement({ postId, path }: { postId: string; path: string }) {
  const [auth, settings] = await Promise.all([getAuth(), getSettings("comments")]);
  return (
    <>
      <ReactionBar postId={postId} signedIn={!!auth} nextPath={path} />
      <CommentsSection
        postId={postId}
        signedIn={!!auth}
        canComment={!!auth && can(auth.actor, "comment.create")}
        enabled={settings.enabled}
        nextPath={path}
      />
    </>
  );
}
