import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronsUpDown, Menu as MenuIcon, Settings, Trash2, UserRound, UsersRound } from "lucide-react";
import { requireUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { reading } from "@/lib/read/job";
import { alive } from "@/lib/trash";
import { NavLink } from "./nav-link";
import { SignOutButton } from "./sign-out-button";
import { Avatar } from "./ui/avatar";
import { Menu } from "./ui/menu";

const NAV = "sidebar";
const icon = "size-4 shrink-0";

/** Phones: the bar with the button that opens the sidebar as a drawer. */
export function TopBar() {
  return (
    <header className="sticky top-0 z-20 flex h-13 shrink-0 items-center gap-1 border-b border-line bg-bg px-2 lg:hidden">
      <button type="button" popoverTarget={NAV} aria-label="Open menu" className="btn-icon"><MenuIcon className="size-5" /></button>
      <Link href="/dashboard" className="text-base font-semibold tracking-tight">botmon</Link>
    </header>
  );
}

/** The frame paints at once; the people and the account fill in when the database answers. */
export function Sidebar() {
  return (
    <aside id={NAV} popover="auto" aria-label="Main menu" className="drawer flex-col lg:sticky lg:top-0 lg:h-dvh lg:border-r lg:border-line lg:bg-side lg:p-3">
      <Link href="/dashboard" className="mb-3 flex h-ctl shrink-0 items-center px-2.5 text-base font-semibold tracking-tight">botmon</Link>
      <nav aria-label="Main" className="flex flex-1 flex-col gap-0.5">
        <NavLink href="/dashboard"><UsersRound className={icon} />People</NavLink>
        <Suspense fallback={<PeopleSkeleton />}><People /></Suspense>
        <NavLink href="/me" deep><UserRound className={icon} />You</NavLink>
        <span className="flex-1" />
        <NavLink href="/trash"><Trash2 className={icon} />Trash</NavLink>
        <NavLink href="/settings"><Settings className={icon} />Settings</NavLink>
      </nav>
      <div className="mt-2 border-t border-line pt-2">
        <Suspense fallback={<div className="row"><span className="skel size-6 rounded-full" /><span className="skel h-3.5 w-24" /></div>}><Account /></Suspense>
      </div>
    </aside>
  );
}

async function People() {
  const user = await requireUser();
  const people = await db.person.findMany({
    where: { userId: user.id, ...alive },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, chats: { where: alive, select: { readMode: true }, orderBy: { createdAt: "desc" }, take: 1 } },
  });
  return people.map((p) => (
    <NavLink key={p.id} href={`/people/${p.id}`} deep>
      <Avatar name={p.name} className="-mx-1 size-6 text-[10px]" />
      <span className="truncate">{p.name}</span>
      {reading(p.chats[0]?.readMode ?? null) && <span title="Reading the chat" className="size-1.5 shrink-0 animate-pulse rounded-full bg-good"><span className="sr-only">Reading the chat</span></span>}
    </NavLink>
  ));
}

const PeopleSkeleton = () => [20, 16].map((w) => <div key={w} className="row"><span className="skel -mx-1 size-6 rounded-full" /><span className="skel h-3.5" style={{ width: `${w * 4}px` }} /></div>);

async function Account() {
  const user = await requireUser();
  return (
    <Menu
      label="Account" align="start" className="row"
      trigger={
        <>
          {user.image ? <Image src={user.image} alt="" width={24} height={24} className="size-6 rounded-full" /> : <Avatar name={user.name || user.email} />}
          <span className="truncate">{user.name || user.email}</span>
          <ChevronsUpDown className="ml-auto size-4 shrink-0 text-dim" />
        </>
      }
    >
      <p className="truncate px-2.5 py-1.5 text-xs text-dim">{user.email}</p>
      <SignOutButton />
    </Menu>
  );
}
