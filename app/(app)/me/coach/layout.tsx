import Link from "next/link";
import { ChevronLeft } from "lucide-react";

export default function SelfCoachLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="mb-5 flex h-ctl shrink-0 items-center gap-1">
        <Link href="/me" className="btn-icon -ml-2" aria-label="Back to You"><ChevronLeft className="size-4" /></Link>
        <h1 className="title">Coach me</h1>
      </header>
      {children}
    </>
  );
}
