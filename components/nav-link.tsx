"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";

/** Shows only when a page takes a moment: it fades in late, so quick changes never flicker. */
function Pending() {
  const { pending } = useLinkStatus();
  return <span aria-hidden className={`ml-auto size-1.5 shrink-0 rounded-full bg-current transition-opacity ${pending ? "animate-pulse opacity-100 delay-150" : "opacity-0"}`} />;
}

/** `deep`: also active on the pages under it. */
export function NavLink({ href, deep = false, className = "row", active: on = "bg-fill font-medium text-fg", idle = "", children }: {
  href: string; deep?: boolean; className?: string; active?: string; idle?: string; children: React.ReactNode;
}) {
  const path = usePathname();
  const active = path === href || (deep && path.startsWith(`${href}/`));
  return (
    <Link
      href={href} aria-current={active ? (path === href ? "page" : "true") : undefined} className={`${className} ${active ? on : idle}`}
      onClick={(e) => e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover()} // in the phone drawer: close it
    >
      {children}
      <Pending />
    </Link>
  );
}
