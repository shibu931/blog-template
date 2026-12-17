"use client";

import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { mediaUrl } from "@/lib/media-url";
import { deleteMediaAction, listMediaAction, updateMediaAction, uploadMediaAction } from "../actions";
import { ACCEPTED_IMAGE_TYPES, MAX_UPLOAD_BYTES, type MediaDTO, type MediaListItem } from "../shared";

type Item = MediaListItem;

/**
 * The image library. `pick` mode (used by the editor) lets the user choose an image and
 * upload new ones; `manage` mode adds editing details and deleting.
 */
export function MediaLibrary({
  mode,
  initialItems,
  initialNext,
  onPick,
}: {
  mode: "manage" | "pick";
  initialItems?: MediaListItem[];
  initialNext?: string | null;
  onPick?: (media: MediaDTO) => void;
}) {
  const [items, setItems] = useState<Item[]>(initialItems ?? []);
  const [next, setNext] = useState<string | null>(initialNext ?? null);
  const [q, setQ] = useState("");
  const [unused, setUnused] = useState(false);
  const [loading, setLoading] = useState(initialItems === undefined);
  const [uploading, setUploading] = useState(false);
  const [selected, setSelected] = useState<Item | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (opts: { q: string; unused: boolean; before?: string }) => {
    setLoading(true);
    const res = await listMediaAction({
      q: opts.q || undefined,
      unused: opts.unused || undefined,
      before: opts.before,
    });
    setLoading(false);
    if (!res.ok) return void toast.error(res.error.message);
    setItems((prev) => (opts.before ? [...prev, ...res.data.items] : res.data.items));
    setNext(res.data.nextBefore);
  }, []);

  useEffect(() => {
    if (initialItems !== undefined) return;
    let cancelled = false;
    void listMediaAction({}).then((res) => {
      if (cancelled) return;
      setLoading(false);
      if (!res.ok) return void toast.error(res.error.message);
      setItems(res.data.items);
      setNext(res.data.nextBefore);
    });
    return () => {
      cancelled = true;
    };
  }, [initialItems]);

  const search = (e: FormEvent) => {
    e.preventDefault();
    void load({ q, unused });
  };

  const upload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    for (const file of Array.from(files)) {
      if (file.size > MAX_UPLOAD_BYTES) {
        toast.error(`${file.name} is larger than 4 MB.`);
        continue;
      }
      const body = new FormData();
      body.set("file", file);
      const res = await uploadMediaAction(body);
      if (!res.ok) {
        toast.error(`${file.name}: ${res.error.fieldErrors?.file?.[0] ?? res.error.message}`);
        continue;
      }
      setItems((prev) => [res.data, ...prev.filter((i) => i.id !== res.data.id)]);
      if (mode === "pick" && files.length === 1) onPick?.(res.data);
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <form onSubmit={search} className="flex flex-wrap items-end gap-2" role="search">
          <div className="flex flex-col gap-1">
            <Label htmlFor={`media-q-${mode}`}>Search images</Label>
            <Input id={`media-q-${mode}`} value={q} onChange={(e) => setQ(e.target.value)} className="w-56" />
          </div>
          {mode === "manage" && (
            <label className="flex items-center gap-2 pb-2 text-sm">
              <input type="checkbox" checked={unused} onChange={(e) => setUnused(e.target.checked)} />
              Unused only
            </label>
          )}
          <Button type="submit" variant="outline" size="sm">
            Search
          </Button>
        </form>
        <div className="ml-auto">
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPTED_IMAGE_TYPES.join(",")}
            multiple={mode === "manage"}
            className="sr-only"
            aria-label="Upload images"
            onChange={(e) => void upload(e.target.files)}
          />
          <Button type="button" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? <Loader2 className="animate-spin" /> : <ImagePlus />}
            Upload
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">JPEG, PNG, WebP, GIF or AVIF, up to 4 MB. Metadata is removed.</p>

      {items.length === 0 && !loading ? (
        <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          {q || unused ? "No images match." : "No images yet. Upload one to get started."}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-busy={loading}>
          {items.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => (mode === "pick" ? onPick?.(m) : setSelected(m))}
                aria-label={`${mode === "pick" ? "Insert" : "Edit"} ${m.alt || m.originalName}`}
                className="group flex w-full flex-col gap-1 rounded-md border p-1 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- library variants are already resized */}
                <img
                  src={mediaUrl(m.id, 480)}
                  alt={m.alt}
                  width={m.width}
                  height={m.height}
                  loading="lazy"
                  className="aspect-4/3 w-full rounded object-cover"
                />
                <span className="truncate px-1 text-xs">{m.originalName}</span>
                {mode === "manage" && (
                  <span className="px-1 text-[11px] text-muted-foreground">
                    {m.usageCount > 0 ? `Used in ${m.usageCount}` : "Unused"}
                    {!m.alt && " · no alt text"}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {loading && <Loader2 className="mx-auto animate-spin text-muted-foreground" aria-label="Loading" />}
      {next && !loading && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-center"
          onClick={() => void load({ q, unused, before: next })}
        >
          Load more
        </Button>
      )}

      {mode === "manage" && selected && (
        <MediaDetails
          key={selected.id}
          media={selected}
          used={selected.usageCount}
          onClose={() => setSelected(null)}
          onSaved={(m) => {
            setItems((prev) => prev.map((i) => (i.id === m.id ? { ...i, ...m } : i)));
            setSelected(null);
          }}
          onDeleted={(id) => {
            setItems((prev) => prev.filter((i) => i.id !== id));
            setSelected(null);
          }}
        />
      )}
    </div>
  );
}

function MediaDetails({
  media,
  used,
  onClose,
  onSaved,
  onDeleted,
}: {
  media: Item;
  used: number;
  onClose: () => void;
  onSaved: (m: MediaDTO) => void;
  onDeleted: (id: string) => void;
}) {
  const [alt, setAlt] = useState(media.alt);
  const [caption, setCaption] = useState(media.caption);
  const [title, setTitle] = useState(media.title);
  const [credit, setCredit] = useState(media.credit);
  const [tags, setTags] = useState(media.tags.join(", "));
  const [pending, start] = useTransition();

  const save = (e: FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = await updateMediaAction({
        id: media.id,
        alt,
        caption,
        title,
        credit,
        tags: tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      });
      if (!res.ok) return void toast.error(res.error.message);
      toast.success("Saved");
      onSaved(res.data);
    });
  };
  const remove = () =>
    start(async () => {
      if (!window.confirm("Delete this image permanently?")) return;
      const res = await deleteMediaAction({ id: media.id });
      if (!res.ok) return void toast.error(res.error.message);
      toast.success("Image deleted");
      onDeleted(media.id);
    });

  return (
    <form onSubmit={save} className="flex flex-col gap-3 rounded-md border p-4" aria-label="Image details">
      <div className="flex items-start gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- library variants are already resized */}
        <img src={mediaUrl(media.id, 480)} alt={media.alt} className="h-28 w-40 rounded object-cover" />
        <p className="text-xs text-muted-foreground">
          {media.originalName}
          <br />
          {media.width}×{media.height} · {(media.size / 1024).toFixed(0)} KB ·{" "}
          {media.mime.replace("image/", "").toUpperCase()}
          <br />
          {used > 0 ? `Used in ${used} post${used === 1 ? "" : "s"}` : "Not used in any post"}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1 sm:col-span-2">
          <Label htmlFor="m-alt">Alt text</Label>
          <Input id="m-alt" value={alt} maxLength={300} onChange={(e) => setAlt(e.target.value)} />
          <span className="text-xs text-muted-foreground">Describe the image for readers who can&apos;t see it.</span>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="m-caption">Caption</Label>
          <Input id="m-caption" value={caption} maxLength={300} onChange={(e) => setCaption(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="m-title">Title</Label>
          <Input id="m-title" value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="m-credit">Credit</Label>
          <Input id="m-credit" value={credit} maxLength={150} onChange={(e) => setCredit(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="m-tags">Tags (comma separated)</Label>
          <Input id="m-tags" value={tags} onChange={(e) => setTags(e.target.value)} />
        </div>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          Save details
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Button
          type="button"
          size="sm"
          variant="destructive"
          className="ml-auto"
          disabled={pending || used > 0}
          onClick={remove}
        >
          <Trash2 /> Delete
        </Button>
      </div>
    </form>
  );
}
