"use client";

import { useRouter } from "next/navigation";
import { ArrowRight, Ellipsis, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { moveChat, removeChat } from "@/app/actions";
import { ConfirmButton } from "./confirm-button";
import { Menu } from "./ui/menu";

/** For a chat saved to the wrong person: take it off this person, or hand it to the right one. */
export function ChatActions({ chatId, chatWith, personName, others }: { chatId: string; chatWith: string; personName: string; others: { id: string; name: string }[] }) {
  const router = useRouter();
  const fallout = "Reads made from it go to Trash for 30 days, and the timeline items those reads added are erased. If it replaced an earlier chat, that one comes back.";
  return (
    <Menu label="Wrong chat?" trigger={<Ellipsis className="size-4" />}>
      <p className="px-2.5 py-1.5 text-xs text-dim">Wrong chat?</p>
      {others.map((p) => (
        <ConfirmButton
          key={p.id} className="row"
          action={() => moveChat(chatId, p.id)}
          title={`Move this chat to ${p.name}?`}
          description={<>The chat with {chatWith} moves from {personName} to {p.name}. {fallout} Any chat {p.name} has now goes to Trash.</>}
          confirmLabel="Move chat"
          onDone={() => {
            toast.success(`Chat moved to ${p.name}`);
            router.push(`/people/${p.id}`);
          }}
        >
          <ArrowRight className="size-4" /><span className="truncate">Move to {p.name}</span>
        </ConfirmButton>
      ))}
      <ConfirmButton
        className="row text-danger hover:text-danger"
        action={() => removeChat(chatId)}
        title="Remove this chat?"
        description={<>The chat with {chatWith} is taken off {personName} and goes to Trash. {fallout}</>}
        confirmLabel="Remove chat"
        onDone={() => { toast.success("Chat removed"); }}
      >
        <Trash2 className="size-4" />Remove this chat
      </ConfirmButton>
    </Menu>
  );
}
