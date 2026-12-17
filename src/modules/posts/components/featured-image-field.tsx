"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { mediaUrl } from "@/lib/media-url";
import { MediaLibrary } from "@/modules/media/components/media-library";
import type { MediaDTO } from "@/modules/media/shared";

/** Cover image chooser: shows the current image, or the library to pick from. */
export function FeaturedImageField({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [alt, setAlt] = useState<string>("");

  if (picking) {
    return (
      <div className="flex flex-col gap-2 rounded-md border p-3">
        <div className="max-h-72 overflow-y-auto">
          <MediaLibrary
            mode="pick"
            onPick={(m: MediaDTO) => {
              setAlt(m.alt);
              onChange(m.id);
              setPicking(false);
            }}
          />
        </div>
        <Button type="button" size="sm" variant="ghost" className="self-start" onClick={() => setPicking(false)}>
          Cancel
        </Button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3">
      {value ? (
        // eslint-disable-next-line @next/next/no-img-element -- library variants are already resized
        <img src={mediaUrl(value, 480)} alt={alt} className="h-20 w-32 rounded-md border object-cover" />
      ) : (
        <div className="flex h-20 w-32 items-center justify-center rounded-md border border-dashed text-xs text-muted-foreground">
          No cover image
        </div>
      )}
      <div className="flex flex-col gap-1">
        <Button type="button" size="sm" variant="outline" onClick={() => setPicking(true)}>
          {value ? "Change image" : "Choose image"}
        </Button>
        {value && (
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}>
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}
