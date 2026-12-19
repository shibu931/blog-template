"use client";

import DragHandle from "@tiptap/extension-drag-handle-react";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from "@tiptap/react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Code,
  FileCode,
  GripVertical,
  Heading2,
  Heading3,
  Heading4,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Table2,
  Underline as UnderlineIcon,
  Undo2,
  Video,
  ImageIcon,
  MessageSquareWarning,
  Trash2,
  Unlink,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "cn";
import {
  CALLOUT_TONES,
  CODE_LANGUAGES,
  MAX_HTML_BLOCK_CHARS,
  normalizeDocumentJson,
  type PostDocument,
} from "./document";
import { MediaLibrary } from "@/modules/media/components/media-library";
import type { MediaDTO } from "@/modules/media/shared";
import { parseEmbedUrl } from "./embed";
import { createEditorExtensions } from "./extensions";
import { createSlashExtension, type SlashItem, type SlashState } from "./slash";

export type EditorMode = "simple" | "advanced";
type Panel = "link" | "embed" | "html" | "image" | null;

export interface RichEditorProps {
  id?: string;
  value: PostDocument | undefined;
  onChange: (doc: PostDocument) => void;
  mode: EditorMode;
  onModeChange?: (mode: EditorMode) => void;
  /** The author may insert custom HTML blocks (`post.htmlBlock`). */
  canHtmlBlock: boolean;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  /** Accessible name of the writing area. */
  label?: string;
  onEditor?: (editor: Editor | null) => void;
}

const toContent = (doc: PostDocument | undefined): JSONContent =>
  doc && doc.content.length > 0 ? (doc as JSONContent) : { type: "doc", content: [{ type: "paragraph" }] };

export function RichEditor({
  id = "post-editor",
  value,
  onChange,
  mode,
  onModeChange,
  canHtmlBlock,
  disabled = false,
  invalid = false,
  describedBy,
  label = "Post body",
  onEditor,
}: RichEditorProps) {
  const [panel, setPanel] = useState<Panel>(null);
  const [slash, setSlash] = useState<SlashState | null>(null);
  // Latest props for callbacks that outlive a render (the editor and slash menu are created once).
  const live = useRef({ onChange, advanced: mode === "advanced", html: canHtmlBlock });
  useEffect(() => {
    live.current = { onChange, advanced: mode === "advanced", html: canHtmlBlock };
  });

  // The slash menu reads `live` only from ProseMirror event callbacks, never during render.
  // eslint-disable-next-line react-hooks/refs
  const [extensions] = useState(() => [
    ...createEditorExtensions(),
    Placeholder.configure({ placeholder: "Write something, or type / for blocks…" }),
    createSlashExtension({
      getItems: () => slashItems(live.current.advanced, live.current.html, setPanel),
      onState: setSlash,
    }),
  ]);

  const editor = useEditor({
    immediatelyRender: false,
    extensions,
    content: toContent(value),
    editable: !disabled,
    editorProps: {
      attributes: {
        id,
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": label,
        ...(describedBy ? { "aria-describedby": describedBy } : {}),
        class: "article-body min-h-80 px-4 py-3 outline-none",
      },
    },
    onUpdate: ({ editor }) => live.current.onChange(normalizeDocumentJson(editor.getJSON()) as PostDocument),
  });

  useEffect(() => {
    onEditor?.(editor);
    return () => onEditor?.(null);
  }, [editor, onEditor]);

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  // An external reset (reload from server, autosave recovery) replaces the content.
  const lastExternal = useRef(value);
  useEffect(() => {
    if (!editor || value === lastExternal.current) return;
    lastExternal.current = value;
    const current = JSON.stringify(normalizeDocumentJson(editor.getJSON()));
    if (current !== JSON.stringify(value ?? { type: "doc", content: [] })) {
      editor.commands.setContent(toContent(value), { emitUpdate: false });
    }
  }, [editor, value]);

  if (!editor) {
    return <div className="min-h-80 rounded-lg border bg-muted/30" aria-busy="true" />;
  }

  return (
    <div
      className={cn("rounded-lg border bg-background", invalid && "border-destructive")}
      data-testid="rich-editor"
      data-mode={mode}
    >
      {!disabled && (
        <Toolbar
          editor={editor}
          mode={mode}
          onModeChange={onModeChange}
          canHtmlBlock={canHtmlBlock}
          panel={panel}
          setPanel={setPanel}
        />
      )}
      {panel && <PanelBar editor={editor} panel={panel} close={() => setPanel(null)} />}
      <div className="relative">
        {!disabled && mode === "advanced" && (
          <DragHandle editor={editor}>
            <span
              className="flex size-5 cursor-grab items-center justify-center rounded text-muted-foreground hover:bg-muted"
              aria-label="Drag to move block"
              title="Drag to move block"
            >
              <GripVertical className="size-4" />
            </span>
          </DragHandle>
        )}
        <EditorContent editor={editor} />
      </div>
      {slash && slash.items.length > 0 && slash.rect && <SlashMenu state={slash} />}
    </div>
  );
}

function slashItems(advanced: boolean, html: boolean, setPanel: (p: Panel) => void): SlashItem[] {
  const del = (e: Editor, r: { from: number; to: number }) => e.chain().focus().deleteRange(r);
  const items: SlashItem[] = [
    {
      id: "h2",
      label: "Heading 2",
      hint: "Section heading",
      keywords: "heading title h2",
      run: ({ editor, range }) => del(editor, range).setNode("heading", { level: 2 }).run(),
    },
    {
      id: "h3",
      label: "Heading 3",
      hint: "Subsection",
      keywords: "heading h3",
      run: ({ editor, range }) => del(editor, range).setNode("heading", { level: 3 }).run(),
    },
    {
      id: "ul",
      label: "Bulleted list",
      hint: "Unordered list",
      keywords: "list bullet ul",
      run: ({ editor, range }) => del(editor, range).toggleBulletList().run(),
    },
    {
      id: "ol",
      label: "Numbered list",
      hint: "Ordered list",
      keywords: "list number ol",
      run: ({ editor, range }) => del(editor, range).toggleOrderedList().run(),
    },
    {
      id: "quote",
      label: "Quote",
      hint: "Block quote",
      keywords: "blockquote quote",
      run: ({ editor, range }) => del(editor, range).toggleBlockquote().run(),
    },
    {
      id: "table",
      label: "Table",
      hint: "3 × 3 with a header row",
      keywords: "table grid",
      run: ({ editor, range }) => del(editor, range).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
  ];
  if (advanced) {
    items.push(
      {
        id: "h4",
        label: "Heading 4",
        hint: "Minor heading",
        keywords: "heading h4",
        run: ({ editor, range }) => del(editor, range).setNode("heading", { level: 4 }).run(),
      },
      {
        id: "code",
        label: "Code block",
        hint: "Highlighted code",
        keywords: "code snippet pre",
        run: ({ editor, range }) =>
          del(editor, range)
            .setCodeBlock({ language: "text" } as never)
            .run(),
      },
      {
        id: "hr",
        label: "Divider",
        hint: "Horizontal rule",
        keywords: "divider hr rule line",
        run: ({ editor, range }) => del(editor, range).setHorizontalRule().run(),
      },
      {
        id: "callout",
        label: "Callout",
        hint: "Highlighted note",
        keywords: "callout note tip warning",
        run: ({ editor, range }) =>
          del(editor, range)
            .insertContent({ type: "callout", content: [{ type: "paragraph" }] })
            .run(),
      },
      {
        id: "image",
        label: "Image",
        hint: "From the media library",
        keywords: "image picture photo figure media",
        run: ({ editor, range }) => {
          del(editor, range).run();
          setPanel("image");
        },
      },
      {
        id: "embed",
        label: "Video embed",
        hint: "YouTube or Vimeo",
        keywords: "embed video youtube vimeo",
        run: ({ editor, range }) => {
          del(editor, range).run();
          setPanel("embed");
        },
      },
    );
    if (html) {
      items.push({
        id: "html",
        label: "Custom HTML",
        hint: "Sanitized HTML block",
        keywords: "html custom",
        run: ({ editor, range }) => {
          del(editor, range).run();
          setPanel("html");
        },
      });
    }
  }
  return items;
}

function SlashMenu({ state }: { state: SlashState }) {
  const rect = state.rect!;
  return (
    <div
      role="listbox"
      aria-label="Insert block"
      className="fixed z-50 w-64 overflow-hidden rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
      style={{ top: rect.bottom + 6, left: rect.left }}
    >
      {state.items.map((item, i) => (
        <button
          key={item.id}
          type="button"
          role="option"
          aria-selected={i === state.index}
          onMouseDown={(e) => {
            e.preventDefault();
            state.select(item);
          }}
          className={cn(
            "flex w-full flex-col rounded-md px-2 py-1.5 text-left text-sm",
            i === state.index && "bg-accent text-accent-foreground",
          )}
        >
          <span className="font-medium">{item.label}</span>
          <span className="text-xs text-muted-foreground">{item.hint}</span>
        </button>
      ))}
    </div>
  );
}

function Tool({
  label,
  onClick,
  active = false,
  disabled = false,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant={active ? "secondary" : "ghost"}
      size="icon-sm"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

const Sep = () => <span className="mx-1 h-5 w-px bg-border" aria-hidden />;

function Toolbar({
  editor,
  mode,
  onModeChange,
  canHtmlBlock,
  panel,
  setPanel,
}: {
  editor: Editor;
  mode: EditorMode;
  onModeChange?: (m: EditorMode) => void;
  canHtmlBlock: boolean;
  panel: Panel;
  setPanel: (p: Panel) => void;
}) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      link: e.isActive("link"),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      h4: e.isActive("heading", { level: 4 }),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
      codeBlock: e.isActive("codeBlock"),
      callout: e.isActive("callout"),
      table: e.isActive("table"),
      left: e.isActive({ textAlign: "left" }),
      center: e.isActive({ textAlign: "center" }),
      right: e.isActive({ textAlign: "right" }),
      justify: e.isActive({ textAlign: "justify" }),
      undo: e.can().undo(),
      redo: e.can().redo(),
      language: (e.getAttributes("codeBlock").language as string | undefined) ?? "text",
      tone: (e.getAttributes("callout").tone as string | undefined) ?? "info",
    }),
  });
  const advanced = mode === "advanced";
  const run = () => editor.chain().focus();

  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 border-b p-1.5">
      <Tool label="Undo" onClick={() => run().undo().run()} disabled={!s.undo}>
        <Undo2 />
      </Tool>
      <Tool label="Redo" onClick={() => run().redo().run()} disabled={!s.redo}>
        <Redo2 />
      </Tool>
      <Sep />
      <Tool label="Heading 2" active={s.h2} onClick={() => run().toggleHeading({ level: 2 }).run()}>
        <Heading2 />
      </Tool>
      <Tool label="Heading 3" active={s.h3} onClick={() => run().toggleHeading({ level: 3 }).run()}>
        <Heading3 />
      </Tool>
      {advanced && (
        <Tool label="Heading 4" active={s.h4} onClick={() => run().toggleHeading({ level: 4 }).run()}>
          <Heading4 />
        </Tool>
      )}
      <Sep />
      <Tool label="Bold" active={s.bold} onClick={() => run().toggleBold().run()}>
        <Bold />
      </Tool>
      <Tool label="Italic" active={s.italic} onClick={() => run().toggleItalic().run()}>
        <Italic />
      </Tool>
      <Tool label="Underline" active={s.underline} onClick={() => run().toggleUnderline().run()}>
        <UnderlineIcon />
      </Tool>
      <Tool label="Strikethrough" active={s.strike} onClick={() => run().toggleStrike().run()}>
        <Strikethrough />
      </Tool>
      {advanced && (
        <Tool label="Inline code" active={s.code} onClick={() => run().toggleCode().run()}>
          <Code />
        </Tool>
      )}
      <Sep />
      <Tool label="Align left" active={s.left} onClick={() => run().setTextAlign("left").run()}>
        <AlignLeft />
      </Tool>
      <Tool label="Align center" active={s.center} onClick={() => run().setTextAlign("center").run()}>
        <AlignCenter />
      </Tool>
      <Tool label="Align right" active={s.right} onClick={() => run().setTextAlign("right").run()}>
        <AlignRight />
      </Tool>
      {advanced && (
        <Tool label="Justify" active={s.justify} onClick={() => run().setTextAlign("justify").run()}>
          <AlignJustify />
        </Tool>
      )}
      <Sep />
      <Tool label="Bulleted list" active={s.bullet} onClick={() => run().toggleBulletList().run()}>
        <List />
      </Tool>
      <Tool label="Numbered list" active={s.ordered} onClick={() => run().toggleOrderedList().run()}>
        <ListOrdered />
      </Tool>
      <Tool label="Quote" active={s.quote} onClick={() => run().toggleBlockquote().run()}>
        <Quote />
      </Tool>
      <Sep />
      <Tool label="Link" active={s.link || panel === "link"} onClick={() => setPanel(panel === "link" ? null : "link")}>
        <Link2 />
      </Tool>
      {s.link && (
        <Tool label="Remove link" onClick={() => run().unsetLink().run()}>
          <Unlink />
        </Tool>
      )}
      <Tool
        label="Insert table"
        active={s.table}
        onClick={() => run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
      >
        <Table2 />
      </Tool>
      <Tool label="Image" active={panel === "image"} onClick={() => setPanel(panel === "image" ? null : "image")}>
        <ImageIcon />
      </Tool>
      {advanced && (
        <>
          <Tool label="Code block" active={s.codeBlock} onClick={() => run().toggleCodeBlock().run()}>
            <FileCode />
          </Tool>
          <Tool label="Divider" onClick={() => run().setHorizontalRule().run()}>
            <Minus />
          </Tool>
          <Tool
            label="Callout"
            active={s.callout}
            onClick={() =>
              s.callout
                ? run().lift("callout").run()
                : run()
                    .insertContent({ type: "callout", content: [{ type: "paragraph" }] })
                    .run()
            }
          >
            <MessageSquareWarning />
          </Tool>
          <Tool
            label="Video embed"
            active={panel === "embed"}
            onClick={() => setPanel(panel === "embed" ? null : "embed")}
          >
            <Video />
          </Tool>
          {canHtmlBlock && (
            <Tool
              label="Custom HTML block"
              active={panel === "html"}
              onClick={() => setPanel(panel === "html" ? null : "html")}
            >
              <span className="text-[11px] font-semibold">HTML</span>
            </Tool>
          )}
        </>
      )}
      {advanced && s.codeBlock && (
        <select
          aria-label="Code language"
          className="h-7 rounded-md border bg-background px-1.5 text-xs"
          value={s.language}
          onChange={(e) => editor.chain().focus().updateAttributes("codeBlock", { language: e.target.value }).run()}
        >
          {CODE_LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      )}
      {advanced && s.callout && (
        <select
          aria-label="Callout tone"
          className="h-7 rounded-md border bg-background px-1.5 text-xs"
          value={s.tone}
          onChange={(e) => editor.chain().focus().updateAttributes("callout", { tone: e.target.value }).run()}
        >
          {CALLOUT_TONES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      )}
      {advanced && s.table && <TableTools editor={editor} />}
      {onModeChange && (
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Editor mode">
          {(["simple", "advanced"] as const).map((m) => (
            <Button
              key={m}
              type="button"
              size="xs"
              variant={mode === m ? "secondary" : "ghost"}
              aria-pressed={mode === m}
              onClick={() => onModeChange(m)}
            >
              {m === "simple" ? "Simple" : "Advanced"}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function TableTools({ editor }: { editor: Editor }) {
  const r = () => editor.chain().focus();
  return (
    <span className="flex items-center gap-0.5 border-l pl-1" role="group" aria-label="Table">
      <Button
        type="button"
        size="xs"
        variant="ghost"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => r().addRowAfter().run()}
      >
        + Row
      </Button>
      <Button
        type="button"
        size="xs"
        variant="ghost"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => r().addColumnAfter().run()}
      >
        + Col
      </Button>
      <Button
        type="button"
        size="xs"
        variant="ghost"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => r().deleteRow().run()}
      >
        − Row
      </Button>
      <Button
        type="button"
        size="xs"
        variant="ghost"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => r().deleteColumn().run()}
      >
        − Col
      </Button>
      <Button
        type="button"
        size="xs"
        variant="ghost"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => r().toggleHeaderRow().run()}
      >
        Header
      </Button>
      <Button
        type="button"
        size="xs"
        variant="ghost"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => r().mergeOrSplit().run()}
      >
        Merge
      </Button>
      <Tool label="Delete table" onClick={() => r().deleteTable().run()}>
        <Trash2 />
      </Tool>
    </span>
  );
}

function ImagePanel({ editor, close }: { editor: Editor; close: () => void }) {
  const [picked, setPicked] = useState<MediaDTO | null>(null);
  const [alt, setAlt] = useState("");
  const [caption, setCaption] = useState("");

  if (!picked) {
    return (
      <div className="flex flex-col gap-2 border-b bg-muted/30 p-3" role="group" aria-label="Insert image">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium">Choose or upload an image</p>
          <Button type="button" size="sm" variant="ghost" onClick={close}>
            Cancel
          </Button>
        </div>
        <div className="max-h-72 overflow-y-auto">
          <MediaLibrary
            mode="pick"
            onPick={(m) => {
              setPicked(m);
              setAlt(m.alt);
              setCaption(m.caption);
            }}
          />
        </div>
      </div>
    );
  }
  const insert = () => {
    editor
      .chain()
      .focus()
      .insertContent({
        type: "image",
        attrs: {
          mediaId: picked.id,
          alt: alt.trim() || null,
          caption: caption.trim() || null,
          width: picked.width,
          height: picked.height,
        },
      })
      .run();
    close();
  };
  return (
    <div className="flex flex-col gap-2 border-b bg-muted/30 p-3" role="group" aria-label="Image details">
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="flex flex-col gap-1 text-sm">
          <Label htmlFor="img-alt">Alt text</Label>
          <Input id="img-alt" value={alt} maxLength={300} onChange={(e) => setAlt(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1 text-sm">
          <Label htmlFor="img-caption">Caption (optional)</Label>
          <Input id="img-caption" value={caption} maxLength={300} onChange={(e) => setCaption(e.target.value)} />
        </div>
      </div>
      {!alt.trim() && (
        <p className="text-xs text-muted-foreground">
          Without alt text the image is treated as decorative and hidden from screen readers.
        </p>
      )}
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={insert}>
          Insert image
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setPicked(null)}>
          Back
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={close}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function PanelBar({ editor, panel, close }: { editor: Editor; panel: Exclude<Panel, null>; close: () => void }) {
  if (panel === "image") return <ImagePanel editor={editor} close={close} />;
  return <TextPanelBar editor={editor} panel={panel} close={close} />;
}

function TextPanelBar({
  editor,
  panel,
  close,
}: {
  editor: Editor;
  panel: Exclude<Panel, "image" | null>;
  close: () => void;
}) {
  const [text, setText] = useState(() =>
    panel === "link" ? ((editor.getAttributes("link").href as string | undefined) ?? "") : "",
  );
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.focus(), []);

  const apply = () => {
    setError(null);
    const value = text.trim();
    if (panel === "link") {
      if (!value) return void (editor.chain().focus().unsetLink().run(), close());
      const href = /^(\/|#|https?:\/\/|mailto:)/i.test(value) ? value : `https://${value}`;
      if (/^javascript:|^data:/i.test(href)) return setError("That link type isn't allowed.");
      editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
      return close();
    }
    if (panel === "embed") {
      const parsed = parseEmbedUrl(value);
      if (!parsed) return setError("Paste a YouTube or Vimeo video link.");
      editor
        .chain()
        .focus()
        .insertContent({ type: "embed", attrs: { provider: parsed.provider, id: parsed.id } })
        .run();
      return close();
    }
    if (!value) return setError("Enter some HTML.");
    if (value.length > MAX_HTML_BLOCK_CHARS)
      return setError(`At most ${MAX_HTML_BLOCK_CHARS.toLocaleString("en-US")} characters.`);
    editor
      .chain()
      .focus()
      .insertContent({ type: "htmlBlock", attrs: { html: value } })
      .run();
    close();
  };

  const label = panel === "link" ? "Link address" : panel === "embed" ? "Video link" : "HTML";
  return (
    <div className="flex flex-col gap-2 border-b bg-muted/30 p-2" role="group" aria-label={label}>
      <div className="flex items-start gap-2">
        {panel === "html" ? (
          <textarea
            ref={(el) => void (el && !el.dataset.f && ((el.dataset.f = "1"), el.focus()))}
            aria-label={label}
            rows={5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="min-h-24 w-full rounded-md border bg-background p-2 font-mono text-xs"
            placeholder="<p>Text, lists and tables only. Scripts and styles are removed.</p>"
          />
        ) : (
          <Input
            ref={inputRef}
            aria-label={label}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                apply();
              } else if (e.key === "Escape") close();
            }}
            placeholder={
              panel === "link" ? "https://example.com or /content/slug" : "https://www.youtube.com/watch?v=…"
            }
          />
        )}
        <Button type="button" size="sm" onClick={apply}>
          {panel === "link" ? "Apply" : "Insert"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={close}>
          Cancel
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {panel === "html" && (
        <p className="text-xs text-muted-foreground">Sanitized when saved. Only text, lists and tables are kept.</p>
      )}
    </div>
  );
}
