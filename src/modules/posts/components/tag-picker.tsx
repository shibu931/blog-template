"use client";

import { Check, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { searchTagsAction } from "../actions";
import { MAX_TAGS } from "../schemas";

export interface TagOption {
  id: string;
  name: string;
}

/**
 * Picks existing tags (creating tags needs `tag.manage`, on the Tags page). Searches by
 * name prefix on the server as you type.
 */
export function TagPicker({
  id,
  value,
  onChange,
  disabled,
  invalid,
}: {
  id: string;
  value: TagOption[];
  onChange: (tags: TagOption[]) => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<TagOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      const result = await searchTagsAction({ q: query });
      if (cancelled) return;
      setLoading(false);
      setOptions(result.ok ? result.data : []);
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open]);

  const selected = new Set(value.map((t) => t.id));
  const toggle = (tag: TagOption) => {
    if (selected.has(tag.id)) onChange(value.filter((t) => t.id !== tag.id));
    else if (value.length < MAX_TAGS) onChange([...value, tag]);
  };

  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Selected tags">
          {value.map((tag) => (
            <li key={tag.id}>
              <Badge variant="secondary" className="gap-1 pr-1">
                {tag.name}
                <button
                  type="button"
                  className="rounded-sm p-0.5 hover:bg-muted-foreground/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onClick={() => toggle(tag)}
                  disabled={disabled}
                  aria-label={`Remove tag ${tag.name}`}
                >
                  <X aria-hidden className="size-3" />
                </button>
              </Badge>
            </li>
          ))}
        </ul>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            disabled={disabled || value.length >= MAX_TAGS}
            aria-invalid={invalid || undefined}
          >
            <Plus aria-hidden />
            {value.length >= MAX_TAGS ? `Tag limit reached (${MAX_TAGS})` : "Add tags"}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput placeholder="Search tags…" value={query} onValueChange={setQuery} />
            <CommandList>
              <CommandEmpty>{loading ? "Searching…" : "No tags found."}</CommandEmpty>
              {options.length > 0 && (
                <CommandGroup>
                  {options.map((tag) => (
                    <CommandItem key={tag.id} value={tag.id} onSelect={() => toggle(tag)}>
                      <Check aria-hidden className={selected.has(tag.id) ? "opacity-100" : "opacity-0"} />
                      {tag.name}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
