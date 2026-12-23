"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Ellipsis, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deletePerson } from "@/app/actions";
import { ConfirmButton } from "./confirm-button";
import { PersonForm, type Person } from "./person-form";
import { Dialog } from "./ui/dialog";
import { Menu } from "./ui/menu";

export function PersonMenu({ person }: { person: Person }) {
  const { id, name } = person;
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [forgetMe, setForgetMe] = useState(false);
  return (
    <>
      <Menu label={`Options for ${name}`} trigger={<Ellipsis className="size-4" />}>
        <button type="button" className="row" onClick={() => setEditing(true)}><Pencil className="size-4" />Edit details</button>
        <ConfirmButton
          className="row text-danger hover:text-danger"
          action={() => deletePerson(id, { forgetMe })}
          title={`Delete ${name}?`}
          description={
            <>
              {name}, with every chat, read, coach conversation and timeline item, moves to the trash. You can restore everything from <strong className="text-fg">Trash</strong> for 30 days.
              <label className="mt-4 flex cursor-pointer items-start gap-2.5">
                <input type="checkbox" className="check mt-0.5" checked={forgetMe} onChange={(e) => setForgetMe(e.target.checked)} />
                <span>Also forget what this chat taught about me. Your profile keeps only what other chats and you yourself showed; restoring {name} won&apos;t bring this back.</span>
              </label>
            </>
          }
          confirmLabel="Move to trash"
          onDone={() => {
            toast.success(`${name} moved to trash`);
            router.replace("/dashboard");
          }}
        >
          <Trash2 className="size-4" />Delete
        </ConfirmButton>
      </Menu>
      {editing && (
        <Dialog title={`Edit ${name}`} onClose={() => setEditing(false)}>
          <PersonForm person={person} onDone={() => setEditing(false)} />
        </Dialog>
      )}
    </>
  );
}
