"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ReportButton } from "@/modules/moderation/components/report-button";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/format";
import { createCommentAction, deleteOwnCommentAction, editCommentAction, listCommentsAction } from "../actions";
import { MAX_COMMENT_CHARS, MAX_COMMENT_DEPTH, type PublicCommentDTO } from "../shared";

type Node = PublicCommentDTO & { children: Node[] };

function buildTree(list: PublicCommentDTO[]): Node[] {
  const nodes = new Map(list.map((c) => [c.id, { ...c, children: [] as Node[] }]));
  const roots: Node[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  return roots;
}

/** Threaded comments for one post. Posting needs an account; held comments show only to their author. */
export function CommentsSection({
  postId,
  signedIn,
  canComment,
  enabled,
  nextPath,
}: {
  postId: string;
  signedIn: boolean;
  canComment: boolean;
  enabled: boolean;
  nextPath: string;
}) {
  const [comments, setComments] = useState<PublicCommentDTO[] | null>(null);

  const refresh = useCallback(async () => {
    const res = await listCommentsAction({ postId });
    if (res.ok) setComments(res.data);
  }, [postId]);

  useEffect(() => {
    let cancelled = false;
    void listCommentsAction({ postId }).then((res) => {
      if (!cancelled && res.ok) setComments(res.data);
    });
    return () => {
      cancelled = true;
    };
  }, [postId]);

  const tree = useMemo(() => buildTree(comments ?? []), [comments]);
  const visibleCount = (comments ?? []).filter((c) => !c.removed && !c.pending).length;

  return (
    <section aria-labelledby="comments-heading" className="flex flex-col gap-6 border-t pt-8">
      <h2 id="comments-heading" className="text-xl font-semibold tracking-tight">
        Comments{comments ? ` (${visibleCount})` : ""}
      </h2>
      {!enabled ? (
        <p className="text-sm text-muted-foreground">Comments are turned off.</p>
      ) : signedIn && canComment ? (
        <CommentForm postId={postId} parentId={null} onDone={refresh} />
      ) : (
        <p className="text-sm text-muted-foreground">
          <Link href={`/sign-in?next=${encodeURIComponent(nextPath)}`} className="underline">
            Sign in
          </Link>{" "}
          to join the conversation.
        </p>
      )}
      {comments === null ? (
        <p className="text-sm text-muted-foreground" aria-busy="true">
          Loading comments…
        </p>
      ) : tree.length === 0 ? (
        <p className="text-sm text-muted-foreground">No comments yet.</p>
      ) : (
        <ul className="flex flex-col gap-5">
          {tree.map((n) => (
            <CommentItem
              key={n.id}
              node={n}
              postId={postId}
              canReply={enabled && signedIn && canComment}
              signedIn={signedIn}
              onChange={refresh}
            />
          ))}
        </ul>
      )}
      {signedIn && (
        <div className="border-t pt-3">
          <ReportButton subjectType="post" subjectId={postId} label="Report this article" />
        </div>
      )}
    </section>
  );
}

function CommentItem({
  node,
  postId,
  canReply,
  signedIn,
  onChange,
}: {
  node: Node;
  postId: string;
  canReply: boolean;
  signedIn: boolean;
  onChange: () => Promise<void>;
}) {
  const [replying, setReplying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();

  const remove = () =>
    start(async () => {
      if (!window.confirm("Delete your comment?")) return;
      const res = await deleteOwnCommentAction({ id: node.id });
      if (!res.ok) return void toast.error(res.error.message);
      await onChange();
    });

  return (
    <li id={`comment-${node.id}`} className="flex flex-col gap-2">
      {node.removed ? (
        <p className="text-sm text-muted-foreground italic">This comment was removed.</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{node.authorName}</span>
            {" · "}
            <time dateTime={node.createdAt}>{formatDate(node.createdAt)}</time>
            {node.edited ? " · edited" : ""}
            {node.pending ? " · waiting for review (only you can see this)" : ""}
          </p>
          {editing ? (
            <CommentForm
              postId={postId}
              editId={node.id}
              initial={node.body}
              onDone={async () => {
                setEditing(false);
                await onChange();
              }}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <p className="break-words whitespace-pre-wrap">{node.body}</p>
          )}
          {!editing && (
            <div className="flex gap-1">
              {canReply && node.depth < MAX_COMMENT_DEPTH && !node.pending && (
                <Button type="button" size="xs" variant="ghost" onClick={() => setReplying((v) => !v)}>
                  Reply
                </Button>
              )}
              {node.canEdit && (
                <Button type="button" size="xs" variant="ghost" onClick={() => setEditing(true)}>
                  Edit
                </Button>
              )}
              {signedIn && !node.mine && !node.pending && <ReportButton subjectType="comment" subjectId={node.id} />}
              {node.mine && (
                <Button type="button" size="xs" variant="ghost" disabled={pending} onClick={remove}>
                  Delete
                </Button>
              )}
            </div>
          )}
        </>
      )}
      {replying && (
        <CommentForm
          postId={postId}
          parentId={node.id}
          onDone={async () => {
            setReplying(false);
            await onChange();
          }}
          onCancel={() => setReplying(false)}
        />
      )}
      {node.children.length > 0 && (
        <ul className="ml-4 flex flex-col gap-5 border-l pl-4">
          {node.children.map((c) => (
            <CommentItem
              key={c.id}
              node={c}
              postId={postId}
              canReply={canReply}
              signedIn={signedIn}
              onChange={onChange}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function CommentForm({
  postId,
  parentId = null,
  editId,
  initial = "",
  onDone,
  onCancel,
}: {
  postId: string;
  parentId?: string | null;
  editId?: string;
  initial?: string;
  onDone: () => Promise<void>;
  onCancel?: () => void;
}) {
  const [body, setBody] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const label = editId ? "Edit your comment" : parentId ? "Write a reply" : "Add a comment";

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = editId
        ? await editCommentAction({ id: editId, body })
        : await createCommentAction({ postId, parentId, body });
      if (!res.ok) return void setError(res.error.fieldErrors?.body?.[0] ?? res.error.message);
      if (res.data.status === "pending") toast.message("Thanks! Your comment will appear once it has been reviewed.");
      setBody("");
      await onDone();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <Textarea
        aria-label={label}
        value={body}
        maxLength={MAX_COMMENT_CHARS}
        rows={editId || parentId ? 3 : 4}
        onChange={(e) => setBody(e.target.value)}
        placeholder={label}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={pending || body.trim().length === 0}>
          {editId ? "Save" : parentId ? "Reply" : "Post comment"}
        </Button>
        {onCancel && (
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          {body.length}/{MAX_COMMENT_CHARS}
        </span>
      </div>
    </form>
  );
}
