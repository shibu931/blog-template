"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, Menu, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ANNOUNCEMENT_COOKIE } from "@/modules/themes/shared";

/** True when `href` is the page being shown, or a section it is inside (never for the home page). */
function isCurrent(href: string, pathname: string): boolean {
  if (!href.startsWith("/")) return false;
  const path = href.split(/[?#]/)[0]!.replace(/\/$/, "") || "/";
  if (path === "/") return pathname === "/";
  return pathname === path || pathname.startsWith(`${path}/`);
}

/** A menu link that marks the current page for screen readers and styling. */
export function MenuLink({
  href,
  children,
  className,
  onClick,
}: {
  href: string;
  children: ReactNode;
  className?: string;
  onClick?: () => void;
}) {
  const pathname = usePathname();
  return (
    <Link
      href={href}
      className={className}
      aria-current={isCurrent(href, pathname) ? "page" : undefined}
      onClick={onClick}
    >
      {children}
    </Link>
  );
}

/**
 * A top-level menu entry with sub-links (disclosure pattern): a button opens the list on click,
 * tap or keyboard, and a mouse opens it on hover. Escape, a click outside or tabbing away closes it.
 */
export function NavDropdown({
  label,
  href,
  items,
}: {
  label: string;
  href: string;
  items: readonly { label: string; href: string }[];
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLLIElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const hoverOpened = useRef(false);
  const leaveTimer = useRef<number | undefined>(undefined);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);

  const toggle = () => {
    // A mouse click right after hovering confirms the open menu rather than closing it.
    if (hoverOpened.current) {
      hoverOpened.current = false;
      setOpen(true);
      return;
    }
    setOpen((o) => !o);
  };

  return (
    <li
      ref={root}
      className="site-dropdown relative"
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        window.clearTimeout(leaveTimer.current);
        if (!open) hoverOpened.current = true;
        setOpen(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        leaveTimer.current = window.setTimeout(() => {
          hoverOpened.current = false;
          setOpen(false);
        }, 150);
      }}
      onBlur={(e) => {
        if (!root.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <span className="flex items-center gap-0.5">
        {href ? (
          <>
            <MenuLink href={href} className="site-menu-link">
              {label}
            </MenuLink>
            <button
              ref={button}
              type="button"
              aria-expanded={open}
              aria-controls={listId}
              aria-label={`${label}: more links`}
              onClick={toggle}
              className="site-menu-toggle rounded p-0.5"
            >
              <ChevronDown className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
            </button>
          </>
        ) : (
          <button
            ref={button}
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            onClick={toggle}
            className="site-menu-link site-menu-toggle flex items-center gap-1"
          >
            {label}
            <ChevronDown className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
          </button>
        )}
      </span>
      <ul id={listId} hidden={!open} className="site-submenu">
        {items.map((item) => (
          <li key={`${item.href}:${item.label}`}>
            <MenuLink href={item.href} className="site-submenu-link" onClick={() => setOpen(false)}>
              {item.label}
            </MenuLink>
          </li>
        ))}
      </ul>
    </li>
  );
}

/**
 * The small-screen menu: a button that opens either a list below the header or a side panel
 * (a modal dialog, so focus stays inside and Escape closes it). Following a link or searching closes it.
 */
export function MobileMenu({ variant, children }: { variant: "dropdown" | "drawer"; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();

  // Following a link or searching closes the menu; a click on the drawer's backdrop lands on the
  // dialog element itself. Delegated listeners, since links and the search form are children.
  useEffect(() => {
    const el = variant === "drawer" ? dialog.current : panel.current;
    if (!el) return;
    const onClick = (e: Event) => {
      if (e.target === dialog.current || (e.target as Element).closest("a")) setOpen(false);
    };
    const onSubmit = () => setOpen(false);
    // The button is hidden on wide screens (Tailwind's md); a still-open modal would block the page.
    const wide = window.matchMedia("(min-width: 48rem)");
    const onWide = () => wide.matches && setOpen(false);
    el.addEventListener("click", onClick);
    el.addEventListener("submit", onSubmit);
    wide.addEventListener("change", onWide);
    return () => {
      el.removeEventListener("click", onClick);
      el.removeEventListener("submit", onSubmit);
      wide.removeEventListener("change", onWide);
    };
  }, [variant]);

  useEffect(() => {
    if (variant === "drawer") {
      const d = dialog.current;
      if (!d) return;
      if (open && !d.open) d.showModal();
      if (!open && d.open) d.close();
      return;
    }
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, variant]);

  const toggleButton = (
    <button
      ref={button}
      type="button"
      aria-expanded={open}
      aria-controls={panelId}
      onClick={() => setOpen((o) => !o)}
      className="site-menu-button flex items-center gap-1.5 rounded-[var(--radius)] px-2 py-1.5 text-sm"
    >
      {open && variant === "dropdown" ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
      Menu
    </button>
  );

  if (variant === "drawer") {
    return (
      <div className="md:hidden">
        {toggleButton}
        <dialog ref={dialog} id={panelId} aria-label="Menu" className="site-drawer" onClose={() => setOpen(false)}>
          <div className="flex flex-col gap-5 p-5">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="site-menu-button flex items-center gap-1.5 self-end rounded-[var(--radius)] px-2 py-1.5 text-sm"
            >
              <X className="size-5" aria-hidden />
              Close
            </button>
            {children}
          </div>
        </dialog>
      </div>
    );
  }

  return (
    <div className="md:hidden">
      {toggleButton}
      <div id={panelId} ref={panel} hidden={!open} className="site-mobile-panel">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-4 sm:px-6">{children}</div>
      </div>
    </div>
  );
}

/** The announcement bar; closing it remembers this wording for a year (a first-party cookie). */
export function AnnouncementBar({
  cookieValue,
  dismissible,
  children,
}: {
  cookieValue: string;
  dismissible: boolean;
  children: ReactNode;
}) {
  const [closed, setClosed] = useState(false);
  if (closed) return null;
  return (
    <div className="site-announcement" role="region" aria-label="Announcement">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-center gap-3 px-4 py-2 text-center text-sm sm:px-6">
        <p className="flex-1">{children}</p>
        {dismissible && (
          <button
            type="button"
            aria-label="Close announcement"
            className="rounded p-1 hover:bg-[color-mix(in_oklab,currentColor_15%,transparent)]"
            onClick={() => {
              document.cookie = `${ANNOUNCEMENT_COOKIE}=${cookieValue}; path=/; max-age=31536000; samesite=lax`;
              setClosed(true);
            }}
          >
            <X className="size-4" aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
