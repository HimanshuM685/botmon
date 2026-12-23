"use client";

import { useParams } from "next/navigation";
import { NavLink } from "./nav-link";

const TABS = [["", "Read"], ["/coach", "Coach"], ["/timeline", "Timeline"]] as const;

export function PersonTabs() {
  const { id } = useParams<{ id: string }>();
  return (
    <nav aria-label="Sections" className="flex gap-5 border-b border-line">
      {TABS.map(([path, label]) => (
        <NavLink
          key={label} href={`/people/${id}${path}`}
          className="-mb-px flex h-ctl items-center gap-1.5 border-b-2 text-sm transition-colors" active="border-fg font-medium text-fg" idle="border-transparent text-muted hover:text-fg"
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
