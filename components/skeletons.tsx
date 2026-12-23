/**
 * What each page looks like before its data is there. Built from the same cards, paddings and grids as the real
 * pages, so nothing moves when the content lands.
 */
const Bar = ({ className }: { className: string }) => <span className={`skel block ${className}`} />;
const Lines = ({ widths }: { widths: string[] }) => <div className="space-y-2.5">{widths.map((w, i) => <Bar key={i} className={`h-3.5 ${w}`} />)}</div>;

function Page({ label, className = "space-y-6", children }: { label: string; className?: string; children: React.ReactNode }) {
  return <div role="status" aria-busy className={className}><span className="sr-only">{label}</span>{children}</div>;
}

export function PeopleSkeleton() {
  return (
    <Page label="Loading your people">
      <div className="flex h-ctl items-center justify-between"><h1 className="title">People</h1><Bar className="h-ctl w-30 rounded-lg" /></div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1].map((i) => (
          <div key={i} className="card space-y-5 p-5">
            <div className="flex items-center gap-3"><Bar className="size-10 rounded-full" /><div className="flex-1 space-y-2"><Bar className="h-4 w-24" /><Bar className="h-3 w-16" /></div><Bar className="h-7 w-9" /></div>
            <Lines widths={["w-3/4", "w-full", "w-2/3"]} />
          </div>
        ))}
      </div>
    </Page>
  );
}

/** The read itself, also shown in place while the first one is being made. */
export function ReportSkeleton() {
  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="card divide-y divide-line">
        <div className="space-y-4 p-5 sm:p-6"><div className="flex items-end gap-4"><Bar className="h-11 w-16" /><Bar className="h-6 w-52" /></div><Lines widths={["w-full", "w-11/12", "w-2/3"]} /></div>
        <div className="space-y-4 p-5 sm:p-6"><Bar className="h-4 w-28" /><Lines widths={["w-4/5", "w-full", "w-1/2"]} /></div>
        <div className="space-y-3 p-5 sm:p-6"><Bar className="h-4 w-36" /><Bar className="h-10 w-3/5 rounded-2xl" /><Bar className="h-10 w-2/5 rounded-2xl" /><Bar className="h-10 w-1/2 rounded-2xl" /></div>
      </div>
      <div className="card space-y-5 p-5">
        <Bar className="h-4 w-28" />
        {Array.from({ length: 7 }, (_, i) => <div key={i} className="space-y-2"><div className="flex justify-between"><Bar className="h-3.5 w-28" /><Bar className="h-3.5 w-20" /></div><Bar className="h-3 w-full" /></div>)}
      </div>
    </div>
  );
}

export function ReadSkeleton() {
  return (
    <Page label="Loading the read" className="space-y-4">
      <div className="flex h-ctl items-center justify-between"><Bar className="h-3.5 w-40" /><Bar className="size-ctl rounded-lg" /></div>
      <ReportSkeleton />
    </Page>
  );
}

export function CoachSkeleton() {
  return (
    <div data-fill role="status" aria-busy className="flex min-h-0 flex-1 gap-6">
      <span className="sr-only">Loading the conversation</span>
      <div className="hidden w-56 shrink-0 space-y-2 lg:block"><Bar className="h-ctl w-full rounded-lg" />{["w-4/5", "w-3/5", "w-2/3"].map((w) => <div key={w} className="flex h-ctl items-center px-2.5"><Bar className={`h-3.5 ${w}`} /></div>)}</div>
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
        <div className="flex flex-1 flex-col justify-end gap-3 overflow-hidden pb-5">
          <Bar className="h-10 w-3/5 rounded-2xl" /><Bar className="h-10 w-2/5 rounded-2xl" /><Bar className="h-10 w-1/2 self-end rounded-2xl" /><Bar className="h-16 w-3/5 rounded-2xl" />
        </div>
        <div className="h-[calc(var(--ctl)+18px)] rounded-2xl border border-control" />
      </div>
    </div>
  );
}

export function TimelineSkeleton() {
  return (
    <Page label="Loading the timeline">
      <div className="space-y-2"><div className="flex gap-2"><Bar className="h-ctl flex-1 rounded-lg" /><Bar className="h-ctl w-16 rounded-lg" /></div><div className="flex h-6 items-center pointer-coarse:h-11"><Bar className="h-3.5 w-52" /></div></div>
      <Bar className="h-ctl w-72 max-w-full rounded-lg" />
      <div className="space-y-2"><Bar className="h-4 w-32" /><RowsSkeleton n={5} /></div>
    </Page>
  );
}

export function RowsSkeleton({ n = 4 }: { n?: number }) {
  return (
    <div className="card divide-y divide-line">
      {Array.from({ length: n }, (_, i) => <div key={i} className="space-y-2.5 px-4 py-4 sm:px-5"><Bar className={`h-3.5 ${["w-3/5", "w-4/5", "w-1/2"][i % 3]}`} /><Bar className="h-3 w-32" /></div>)}
    </div>
  );
}

export function MeSkeleton() {
  return (
    <Page label="Loading your profile">
      <div className="flex items-center justify-between"><h1 className="title">You</h1><Bar className="h-ctl w-26 rounded-lg" /></div>
      <Lines widths={["w-full max-w-xl", "w-3/4 max-w-lg"]} />
      <div className="card p-5"><Lines widths={["w-full", "w-11/12", "w-1/2"]} /></div>
      <div className="space-y-2"><Bar className="h-4 w-24" /><RowsSkeleton n={3} /></div>
    </Page>
  );
}

export function SettingsSkeleton() {
  return (
    <Page label="Loading settings" className="space-y-8">
      <h1 className="title">Settings</h1>
      {[3, 1, 2].map((n, i) => <div key={i} className="grid gap-4 border-t border-line pt-8 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-10"><div className="space-y-2"><Bar className="h-4 w-24" /><Bar className="h-3 w-44" /></div><RowsSkeleton n={n} /></div>)}
    </Page>
  );
}

export function TrashSkeleton() {
  return <Page label="Loading the trash"><div className="space-y-3"><h1 className="title">Trash</h1><Bar className="h-3.5 w-72 max-w-full" /></div><RowsSkeleton /></Page>;
}
