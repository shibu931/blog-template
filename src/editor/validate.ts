import "server-only";
import { getSchema, type JSONContent } from "@tiptap/core";
import { Node as PmNode } from "@tiptap/pm/model";
import {
  collectHtmlBlocks,
  normalizeDocumentJson,
  postDocumentSchema,
  type BlockNode,
  type PostDocument,
} from "./document";
import { createEditorExtensions } from "./extensions";
import { sanitizeHtmlBlock } from "./sanitize";
import { errors } from "@/server/errors";

let schema: ReturnType<typeof getSchema> | undefined;
const pmSchema = () => (schema ??= getSchema(createEditorExtensions()));

function sanitizeBlocks(blocks: BlockNode[]): BlockNode[] {
  const out: BlockNode[] = [];
  for (const block of blocks) {
    switch (block.type) {
      case "htmlBlock": {
        const html = sanitizeHtmlBlock(block.attrs.html);
        if (html) out.push({ type: "htmlBlock", attrs: { html } });
        break;
      }
      case "blockquote":
      case "callout": {
        const content = sanitizeBlocks(block.content);
        if (content.length > 0) out.push({ ...block, content });
        break;
      }
      case "bulletList":
      case "orderedList":
        out.push({
          ...block,
          content: block.content.map((item) => ({ ...item, content: sanitizeBlocks(item.content) })),
        } as BlockNode);
        break;
      case "table":
        out.push({
          ...block,
          content: block.content.map((row) => ({
            ...row,
            content: row.content.map((cell) => ({ ...cell, content: sanitizeBlocks(cell.content) })),
          })),
        });
        break;
      default:
        out.push(block);
    }
  }
  return out;
}

export interface PrepareOptions {
  /** The actor holds `post.htmlBlock`. */
  canHtmlBlock: boolean;
  /** `html` of the htmlBlocks already in the post: keeping them needs no permission. */
  existingHtml?: readonly string[];
}

/**
 * The only way a client-supplied document reaches storage (ARCHITECTURE.md §6.2):
 *  1. normalize editor output to the canonical stored form,
 *  2. validate it strictly (closed node/mark/attribute set, safe links, embed ids),
 *  3. sanitize every htmlBlock and require `post.htmlBlock` for new or changed ones,
 *  4. check it against the editor's ProseMirror schema (`Node.fromJSON(...).check()`).
 */
export function prepareDocument(raw: unknown, options: PrepareOptions): PostDocument {
  const parsed = postDocumentSchema.safeParse(normalizeDocumentJson(raw));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw errors.validation("The post body isn't valid.", {
      doc: [issue ? `${issue.path.join(".") || "document"}: ${issue.message}` : "Invalid document."],
    });
  }
  const doc: PostDocument = { ...parsed.data, content: sanitizeBlocks(parsed.data.content) };

  const allowed = new Set((options.existingHtml ?? []).map(sanitizeHtmlBlock));
  if (!options.canHtmlBlock && collectHtmlBlocks(doc).some((html) => !allowed.has(html))) {
    throw errors.validation("You can't add custom HTML blocks.", {
      doc: ["Custom HTML blocks need extra permission."],
    });
  }

  try {
    // An empty body is valid for a draft; ProseMirror's own `doc` needs a block, so it is not checked.
    if (doc.content.length > 0) PmNode.fromJSON(pmSchema(), doc as JSONContent).check();
  } catch {
    throw errors.validation("The post body isn't valid.", { doc: ["The document doesn't match the editor's schema."] });
  }
  return doc;
}
