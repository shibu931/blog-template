import { mergeAttributes, Node } from "@tiptap/core";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import { StarterKit } from "@tiptap/starter-kit";
import { CALLOUT_TONES, CODE_LANGUAGES, type EmbedProvider } from "./document";
import { mediaUrl } from "@/lib/media-url";
import { EMBED_LABELS } from "./embed";

/**
 * The editor's node and mark set, shared by the browser editor and the server validator
 * (which builds the same ProseMirror schema and checks every saved document against it).
 * Pure: no React, no DOM access at import time. Keep in step with `postDocumentSchema`
 * (document.ts); `tests/unit/editor-schema.test.ts` fails when they drift apart.
 */

export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return {
      tone: {
        default: "info",
        parseHTML: (el) => {
          const tone = el.getAttribute("data-tone");
          return (CALLOUT_TONES as readonly string[]).includes(tone ?? "") ? tone : "info";
        },
        renderHTML: (attrs) => ({ "data-tone": attrs.tone as string }),
      },
    };
  },
  parseHTML: () => [{ tag: "div[data-callout]" }],
  renderHTML: ({ HTMLAttributes }) => [
    "div",
    mergeAttributes({ "data-callout": "", class: "callout" }, HTMLAttributes),
    0,
  ],
});

export const Embed = Node.create({
  name: "embed",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      provider: { default: "youtube" },
      id: { default: "" },
      title: { default: null },
    };
  },
  parseHTML: () => [{ tag: "div[data-embed]" }],
  renderHTML: ({ node }) => {
    const provider = node.attrs.provider as EmbedProvider;
    return [
      "div",
      { "data-embed": "", class: "embed-placeholder", "data-provider": provider, "data-id": String(node.attrs.id) },
      `${EMBED_LABELS[provider] ?? "Video"} video · ${String(node.attrs.id)}`,
    ];
  },
});

export const LibraryImage = Node.create({
  name: "image",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      mediaId: { default: "" },
      alt: { default: null },
      caption: { default: null },
      width: { default: null },
      height: { default: null },
    };
  },
  parseHTML: () => [{ tag: "figure[data-media-id]" }],
  renderHTML: ({ node }) => [
    "figure",
    { "data-media-id": String(node.attrs.mediaId), class: "editor-figure" },
    [
      "img",
      {
        src: mediaUrl(String(node.attrs.mediaId), 960),
        alt: node.attrs.alt ? String(node.attrs.alt) : "",
        style: "max-width:100%;height:auto",
      },
    ],
    ...(node.attrs.caption ? [["figcaption", String(node.attrs.caption)]] : []),
  ],
});

export const HtmlBlock = Node.create({
  name: "htmlBlock",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { html: { default: "" } };
  },
  parseHTML: () => [{ tag: "pre[data-html-block]" }],
  renderHTML: ({ node }) => ["pre", { "data-html-block": "", class: "html-block-source" }, String(node.attrs.html)],
});

/**
 * `htmlBlock` is always in the schema (stored documents may contain it); inserting one is
 * only offered to roles holding `post.htmlBlock`, and the server enforces that again.
 */
export function createEditorExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [2, 3, 4] },
      link: {
        openOnClick: false,
        autolink: true,
        protocols: ["mailto"],
        defaultProtocol: "https",
        HTMLAttributes: { rel: "noopener noreferrer nofollow ugc" },
      },
    }),
    TextAlign.configure({ types: ["heading", "paragraph"], alignments: ["left", "center", "right", "justify"] }),
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    Callout,
    Embed,
    LibraryImage,
    HtmlBlock,
  ];
}

export { CODE_LANGUAGES };
