"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment } from "react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { segmentTitle, type NavGroup } from "../_lib/nav";

/**
 * Breadcrumbs from the URL. Segments that are not nav pages (ids) show as "Details". Only the
 * viewer's own navigation names pages: a section they cannot open is not named (its 404 page
 * must not reveal what lives there).
 */
export function AdminBreadcrumbs({ nav }: { nav: NavGroup[] }) {
  const pathname = usePathname();
  const segments = pathname.split("/").filter(Boolean);
  const crumbs = segments.map((_, i) => {
    const href = `/${segments.slice(0, i + 1).join("/")}`;
    return { href, title: segmentTitle(href, nav) ?? (i === 0 ? "Dashboard" : "Details") };
  });
  if (crumbs[0]) crumbs[0].title = "Dashboard";

  return (
    <Breadcrumb>
      <BreadcrumbList>
        {crumbs.map((crumb, i) => {
          const last = i === crumbs.length - 1;
          return (
            <Fragment key={crumb.href}>
              {i > 0 && <BreadcrumbSeparator className={i < crumbs.length - 1 ? "hidden md:block" : undefined} />}
              <BreadcrumbItem className={!last ? "hidden md:inline-flex" : undefined}>
                {last ? (
                  <BreadcrumbPage>{crumb.title}</BreadcrumbPage>
                ) : (
                  <BreadcrumbLink asChild>
                    <Link href={crumb.href}>{crumb.title}</Link>
                  </BreadcrumbLink>
                )}
              </BreadcrumbItem>
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
