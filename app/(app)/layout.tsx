import { Sidebar, TopBar } from "@/components/sidebar";

// Session is read from cookies on every request.
export const dynamic = "force-dynamic";

/** Waits for nothing, so the frame is on screen at once. Each page checks the user itself (requireUser). */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
      <Sidebar />
      {/* A page marked data-fill (the coach) is exactly one screen tall and scrolls inside itself. Only its own scrollers
          take a drag: with the iPhone keyboard open, dragging the page would slide the message box behind the keyboard. */}
      <div className="flex min-h-dvh flex-col has-data-fill:h-dvh has-data-fill:touch-pinch-zoom">
        <TopBar />
        <main className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col px-4 pt-5 pb-16 has-data-fill:pb-3 sm:px-8 lg:pt-8">{children}</main>
      </div>
    </div>
  );
}
