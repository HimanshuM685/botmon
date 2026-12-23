import { Trash2 } from "lucide-react";
import { requireUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { PROVIDERS } from "@/lib/ai/models";
import { deleteKey, setDefaultProvider } from "@/app/actions";
import { DeleteAccountButton } from "@/components/delete-account-button";
import { KeyForm } from "@/components/key-form";
import { KeyModel } from "@/components/key-model";
import { ConfirmButton } from "@/components/confirm-button";
import { ReplyDetailsToggle } from "@/components/reply-details";
import { ThemePicker } from "@/components/theme";
import { SubmitButton } from "@/components/ui/controls";
import { TrainingSwitch } from "@/components/training-consent";
import { trainingStatus } from "@/lib/training/consent";

export const metadata = { title: "Settings" };

export default async function Settings() {
  const user = await requireUser();
  const [keys, me] = await Promise.all([
    db.apiKey.findMany({ where: { userId: user.id }, select: { provider: true, model: true, last4: true }, orderBy: { createdAt: "asc" } }),
    db.user.findUnique({ where: { id: user.id }, select: { defaultProvider: true, trainingConsentAt: true, trainingAnsweredAt: true, trainingVersion: true } }),
  ]);
  const active = me?.defaultProvider ?? keys[0]?.provider;

  return (
    <div className="arrive space-y-8">
      <h1 className="title">Settings</h1>

      <Section title="AI keys" text="Reads and the coach run on your own key. Removing one deletes it at once: keys are secrets, so they never sit in the trash.">
        {keys.length > 0 && (
          <ul className="card divide-y divide-line">
            {keys.map((k) => (
              <li key={k.provider} className="flex flex-wrap items-center gap-2 px-5 py-3.5">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-medium">{PROVIDERS[k.provider].label}{k.provider === active && <span className="ml-2 text-[13px] text-good">In use</span>}</p>
                  <p className="truncate text-[13px] text-dim">{k.model}, key ending {k.last4}</p>
                </div>
                <KeyModel provider={k.provider} model={k.model} />
                {k.provider !== active && <form action={setDefaultProvider.bind(null, k.provider)}><SubmitButton className="btn-ghost">Use this</SubmitButton></form>}
                <ConfirmButton
                  action={deleteKey.bind(null, k.provider)} className="btn-icon hover:text-danger" ariaLabel={`Remove your ${PROVIDERS[k.provider].label} key`}
                  title={`Remove your ${PROVIDERS[k.provider].label} key?`}
                  description="The key is deleted right away and can't be restored. You can paste it again any time."
                  confirmLabel="Remove key"
                >
                  <Trash2 className="size-4" />
                </ConfirmButton>
              </li>
            ))}
          </ul>
        )}
        <div className="card p-5">
          <h3 className="mb-4 font-semibold">{keys.length ? "Add or replace a key" : "Add a key"}</h3>
          <KeyForm />
        </div>
      </Section>

      <Section title="Appearance" text="System follows your device. Kept in this browser.">
        <div className="card flex flex-wrap items-center justify-between gap-3 px-5 py-4"><span className="font-medium">Theme</span><ThemePicker /></div>
      </Section>

      <Section title="Coach" text="How replies are shown to you.">
        <div className="card"><ReplyDetailsToggle /></div>
      </Section>

      <Section title="Your data" text="Everything here is yours to take or to erase.">
        <TrainingSwitch initial={trainingStatus(me).on} />
        <div className="card divide-y divide-line">
          <div className="flex flex-wrap items-center gap-4 px-5 py-4">
            <div className="flex-1 basis-60"><p className="font-medium">Export</p><p className="mt-0.5 text-[13px] text-muted">Every person, chat and read as one JSON file.</p></div>
            <a href="/api/export" className="btn-ghost">Export data</a>
          </div>
          <div className="flex flex-wrap items-center gap-4 px-5 py-4">
            <div className="flex-1 basis-60"><p className="font-medium">Delete account</p><p className="mt-0.5 text-[13px] text-muted">You have 30 days to change your mind: sign in and restore. After that it&apos;s erased for good.</p></div>
            <DeleteAccountButton />
          </div>
        </div>
      </Section>
    </div>
  );
}

function Section({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-4 border-t border-line pt-8 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-10">
      <div><h2 className="text-base font-semibold">{title}</h2><p className="mt-1 max-w-prose text-[13px] text-muted">{text}</p></div>
      <div className="min-w-0 space-y-4">{children}</div>
    </section>
  );
}
