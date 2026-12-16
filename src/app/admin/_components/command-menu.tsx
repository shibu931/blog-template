"use client";

import { ExternalLink, FileText, KeyRound, Search, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { searchPostsAction } from "@/modules/posts/actions";
import { STATUS_LABELS, type PostStatus } from "@/modules/posts/shared";
import type { NavGroup } from "../_lib/nav";
import { NavIconGlyph } from "./nav-icon";

/**
 * Command palette (⌘K / Ctrl+K): jump to any admin page the user can open, to their
 * account, or to a post by title (posts the user can open; the server scopes the search).
 */
export function CommandMenu({ nav }: { nav: NavGroup[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [posts, setPosts] = useState<{ id: string; title: string; status: PostStatus }[]>([]);
  const router = useRouter();
  const searchesPosts = nav.some((g) => g.items.some((i) => i.href === "/admin/posts"));

  useEffect(() => {
    const term = query.trim();
    if (!open || !searchesPosts || term.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const result = await searchPostsAction({ q: term });
      if (!cancelled) setPosts(result.ok ? result.data : []);
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open, searchesPosts]);
  const postResults = query.trim().length >= 2 ? posts : [];

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href);
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="h-8 gap-2 text-muted-foreground sm:w-56 sm:justify-start"
        onClick={() => setOpen(true)}
        aria-label="Search the dashboard"
      >
        <Search aria-hidden />
        <span className="hidden sm:inline">Search…</span>
        <kbd className="ml-auto hidden rounded border bg-muted px-1.5 font-mono text-[10px] sm:inline">Ctrl K</kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} title="Search the dashboard" description="Go to a page">
        <Command>
          <CommandInput
            placeholder={searchesPosts ? "Go to a page or post…" : "Go to…"}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            <CommandEmpty>No results.</CommandEmpty>
            {postResults.length > 0 && (
              <CommandGroup heading="Posts" forceMount>
                {postResults.map((post) => (
                  <CommandItem
                    key={post.id}
                    value={`post ${post.id} ${post.title}`}
                    keywords={[query]}
                    onSelect={() => go(`/admin/posts/${post.id}`)}
                  >
                    <FileText aria-hidden />
                    <span className="truncate">{post.title}</span>
                    <span className="ml-auto text-xs text-muted-foreground">{STATUS_LABELS[post.status]}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {nav.map((group) => (
              <CommandGroup key={group.label} heading={group.label}>
                {group.items.map((item) => (
                  <CommandItem
                    key={item.href}
                    value={`${item.title} ${item.keywords?.join(" ") ?? ""}`}
                    onSelect={() => go(item.href)}
                  >
                    <NavIconGlyph icon={item.icon} />
                    {item.title}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
            <CommandSeparator />
            <CommandGroup heading="Account">
              <CommandItem value="Profile account name" onSelect={() => go("/account")}>
                <UserRound aria-hidden />
                Profile
              </CommandItem>
              <CommandItem value="Password sessions security" onSelect={() => go("/account/security")}>
                <KeyRound aria-hidden />
                Password &amp; sessions
              </CommandItem>
              <CommandItem value="View site public website" onSelect={() => go("/")}>
                <ExternalLink aria-hidden />
                View site
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
