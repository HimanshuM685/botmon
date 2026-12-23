import { Suspense } from "react";
import { requireUser } from "@/lib/auth/server";
import { getPerson } from "@/lib/data";
import { RELATIONS } from "@/lib/labels";
import { PersonMenu } from "@/components/person-menu";
import { PersonTabs } from "@/components/person-tabs";

export default function PersonLayout({ children, params }: LayoutProps<"/people/[id]">) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-ctl shrink-0 items-center gap-3">
        <Suspense fallback={<><h1 className="skel h-6 w-32"><span className="sr-only">Loading</span></h1><span className="skel h-6 w-16" /></>}><Person params={params} /></Suspense>
      </header>
      <div className="mt-2 mb-5 shrink-0"><PersonTabs /></div>
      {children}
    </div>
  );
}

/** Someone else's or a deleted person: nothing here, the page under it answers "not found". */
async function Person({ params }: { params: LayoutProps<"/people/[id]">["params"] }) {
  const user = await requireUser();
  const person = await getPerson(user.id, (await params).id);
  if (!person) return null;
  const { id, name, relation, gender, notes } = person;
  return (
    <>
      <h1 className="title truncate">{name}</h1>
      <span className="chip">{RELATIONS[relation]}</span>
      <span className="ml-auto"><PersonMenu person={{ id, name, relation, gender, notes }} /></span>
    </>
  );
}
