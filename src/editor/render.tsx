import { Fragment, type ReactNode } from "react";
import { deriveContent, type BlockNode, type InlineNode, type Mark, type PostDocument } from "./document";

/**
 * Renders a stored post document to React elements. No HTML strings are involved: every
 * node maps to an element, text is escaped by React, and link targets were validated by
 * `postDocumentSchema` when saved (http/https/mailto or same-site paths only).
 */
export function DocumentContent({ doc }: { doc: PostDocument }) {
  // Heading ids follow the same order and de-duplication as the stored table of contents.
  const ids = deriveContent(doc).toc.map((t) => t.id);
  let next = 0;
  const headingId = () => ids[next++];

  const renderInline = (nodes: InlineNode[] | undefined): ReactNode =>
    (nodes ?? []).map((node, i) => {
      if (node.type === "hardBreak") return <br key={i} />;
      return <Fragment key={i}>{applyMarks(node.text, node.marks ?? [])}</Fragment>;
    });

  const renderBlocks = (blocks: BlockNode[]): ReactNode =>
    blocks.map((block, i) => {
      switch (block.type) {
        case "paragraph":
          return <p key={i}>{renderInline(block.content)}</p>;
        case "heading": {
          const hasText = (block.content ?? []).some((n) => n.type === "text" && n.text.trim());
          const Tag = `h${block.attrs.level}` as "h2" | "h3" | "h4";
          return (
            <Tag key={i} id={hasText ? headingId() : undefined}>
              {renderInline(block.content)}
            </Tag>
          );
        }
        case "blockquote":
          return <blockquote key={i}>{renderBlocks(block.content)}</blockquote>;
        case "bulletList":
          return (
            <ul key={i}>
              {block.content.map((item, j) => (
                <li key={j}>{renderBlocks(item.content)}</li>
              ))}
            </ul>
          );
        case "orderedList":
          return (
            <ol key={i} start={block.attrs?.start}>
              {block.content.map((item, j) => (
                <li key={j}>{renderBlocks(item.content)}</li>
              ))}
            </ol>
          );
      }
    });

  return <>{renderBlocks(doc.content)}</>;
}

function applyMarks(text: string, marks: Mark[]): ReactNode {
  return marks.reduce<ReactNode>((child, mark) => {
    switch (mark.type) {
      case "bold":
        return <strong>{child}</strong>;
      case "italic":
        return <em>{child}</em>;
      case "code":
        return <code>{child}</code>;
      case "link": {
        const external = !mark.attrs.href.startsWith("/");
        return (
          <a href={mark.attrs.href} rel={external ? "noopener noreferrer nofollow ugc" : undefined}>
            {child}
          </a>
        );
      }
    }
  }, text);
}
