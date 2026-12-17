import { Fragment, type ReactNode } from "react";
import {
  deriveContent,
  type BlockNode,
  type InlineNode,
  type Mark,
  type PostDocument,
  type TextAlignment,
} from "./document";
import { mediaSrcSet, mediaUrl } from "@/lib/media-url";
import { EmbedFacade } from "./embed-facade";
import { highlightCode } from "./highlight";
import { sanitizeHtmlBlock } from "./sanitize";

/**
 * Renders a stored post document to React elements. Every node maps to an element and text
 * is escaped by React; link targets were validated when saved. The single exception is
 * `htmlBlock`, whose HTML is re-sanitized here (defense in depth) before being injected.
 */
export function DocumentContent({ doc }: { doc: PostDocument }) {
  // Heading ids follow the same order and de-duplication as the stored table of contents.
  const ids = deriveContent(doc).toc.map((t) => t.id);
  let next = 0;
  const headingId = () => ids[next++];

  const alignClass = (a?: TextAlignment) => (a ? `text-${a}` : undefined);

  const renderInline = (nodes: InlineNode[] | undefined): ReactNode =>
    (nodes ?? []).map((node, i) => {
      if (node.type === "hardBreak") return <br key={i} />;
      return <Fragment key={i}>{applyMarks(node.text, node.marks ?? [])}</Fragment>;
    });

  const renderBlocks = (blocks: BlockNode[]): ReactNode =>
    blocks.map((block, i) => {
      switch (block.type) {
        case "paragraph":
          return (
            <p key={i} className={alignClass(block.attrs?.textAlign)}>
              {renderInline(block.content)}
            </p>
          );
        case "heading": {
          const hasText = (block.content ?? []).some((n) => n.type === "text" && n.text.trim());
          const Tag = `h${block.attrs.level}` as "h2" | "h3" | "h4";
          return (
            <Tag key={i} id={hasText ? headingId() : undefined} className={alignClass(block.attrs.textAlign)}>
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
        case "codeBlock":
          return (
            <CodeBlock
              key={i}
              code={(block.content ?? []).map((n) => n.text).join("")}
              language={block.attrs?.language ?? "text"}
            />
          );
        case "horizontalRule":
          return <hr key={i} />;
        case "callout":
          return (
            <aside key={i} className="article-callout" data-tone={block.attrs?.tone ?? "info"}>
              {renderBlocks(block.content)}
            </aside>
          );
        case "table":
          return (
            <div key={i} className="article-table">
              <table>
                <tbody>
                  {block.content.map((row, r) => (
                    <tr key={r}>
                      {row.content.map((cell, c) => {
                        const Cell = cell.type === "tableHeader" ? "th" : "td";
                        return (
                          <Cell key={c} colSpan={cell.attrs?.colspan} rowSpan={cell.attrs?.rowspan}>
                            {renderBlocks(cell.content)}
                          </Cell>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        case "image": {
          const { mediaId, alt, caption, width, height } = block.attrs;
          return (
            <figure key={i} className="article-figure">
              {/* eslint-disable-next-line @next/next/no-img-element -- library variants are already resized */}
              <img
                src={mediaUrl(mediaId, 960)}
                srcSet={mediaSrcSet(mediaId)}
                sizes="(min-width: 768px) 720px, 100vw"
                alt={alt ?? ""}
                width={width}
                height={height}
                loading="lazy"
                decoding="async"
                className="h-auto max-w-full rounded-md"
              />
              {caption ? <figcaption className="mt-2 text-sm text-muted-foreground">{caption}</figcaption> : null}
            </figure>
          );
        }
        case "embed":
          return <EmbedFacade key={i} provider={block.attrs.provider} id={block.attrs.id} title={block.attrs.title} />;
        case "htmlBlock": {
          const html = sanitizeHtmlBlock(block.attrs.html);
          return html ? <div key={i} className="article-html" dangerouslySetInnerHTML={{ __html: html }} /> : null;
        }
      }
    });

  return <>{renderBlocks(doc.content)}</>;
}

async function CodeBlock({ code, language }: { code: string; language: Parameters<typeof highlightCode>[1] }) {
  const lines = await highlightCode(code, language);
  return (
    <pre className="article-code" data-language={language}>
      <code>
        {lines.map((line, i) => (
          <Fragment key={i}>
            {line.map((tok, j) => (
              <span
                key={j}
                style={
                  {
                    "--shiki-light": tok.light,
                    "--shiki-dark": tok.dark,
                    fontWeight: tok.bold ? 600 : undefined,
                    fontStyle: tok.italic ? "italic" : undefined,
                  } as React.CSSProperties
                }
              >
                {tok.text}
              </span>
            ))}
            {i < lines.length - 1 ? "\n" : null}
          </Fragment>
        ))}
      </code>
    </pre>
  );
}

function applyMarks(text: string, marks: Mark[]): ReactNode {
  return marks.reduce<ReactNode>((child, mark) => {
    switch (mark.type) {
      case "bold":
        return <strong>{child}</strong>;
      case "italic":
        return <em>{child}</em>;
      case "underline":
        return <u>{child}</u>;
      case "strike":
        return <s>{child}</s>;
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
