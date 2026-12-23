"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { PersonForm } from "./person-form";
import { Dialog } from "./ui/dialog";

export function AddPerson({ left }: { left: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-primary" disabled={!left} onClick={() => setOpen(true)}><Plus className="size-4" />Add person</button>
      {open && (
        <Dialog title="Add a person" description={`You can add ${left} more.`} onClose={() => setOpen(false)}>
          <PersonForm />
        </Dialog>
      )}
    </>
  );
}
