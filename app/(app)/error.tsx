"use client";

import { useEffect, useTransition } from "react";
import { Button } from "@/components/ui/controls";

export default function Error({ error, retry }: { error: Error; retry: () => void }) {
  const [pending, start] = useTransition();
  useEffect(() => console.error(error), [error]);
  return (
    <div role="alert" className="m-auto max-w-sm py-16 text-center">
      <h1 className="title">This page didn&apos;t load</h1>
      <p className="mt-2 text-muted">Your data is safe. Try again; if it keeps failing, reload the page.</p>
      <Button className="btn-ghost mt-5" pending={pending} onClick={() => start(retry)}>Try again</Button>
    </div>
  );
}
