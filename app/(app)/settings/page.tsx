import { requireUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { PROVIDERS } from "@/lib/ai/models";
import { deleteKey, setDefaultProvider } from "@/app/actions";
import { DeleteAccountButton } from "@/components/delete-account-button";
import { KeyForm } from "@/components/key-form";
import { KeyModel } from "@/components/key-model";
import { ConfirmButton } from "@/components/confirm-button";
import { ReplyDetailsToggle } from "@/components/reply-details";

export const metadata = { title: "Settings" };

export default async function Settings() {
  const user = await requireUser();
  const [keys, me] = await Promise.all([
    db.apiKey.findMany({ where: { userId: user.id }, select: { provider: true, model: true, last4: true }, orderBy: { createdAt: "asc" } }),
    db.user.findUnique({ where: { id: user.id }, select: { defaultProvider: true } }),
  ]);
  const active = me?.defaultProvider ?? keys[0]?.provider;

  return (
    <div className="space-y-10">
      <h1 className="display text-4xl">Settings</h1>

      <section className="space-y-4">
        <h2 className="display text-2xl">AI keys</h2>
        <p className="text-sm text-dim">Removing a key deletes it immediately (keys are secrets, so they never sit in the trash).</p>
        {keys.length > 0 && (
          <ul className="card divide-y divide-line">
            {keys.map((k) => (
              <li key={k.provider} className="flex flex-wrap items-center gap-3 px-6 py-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {PROVIDERS[k.provider].label}
                    {k.provider === active && <span className="chip ml-2 border-mint/40 text-mint">In use</span>}
                  </p>
                  <p className="font-mono text-xs text-dim">{k.model} · ••••{k.last4}</p>
                </div>
                <KeyModel provider={k.provider} model={k.model} />
                {k.provider !== active && (
                  <form action={setDefaultProvider.bind(null, k.provider)}>
                    <button className="btn-ghost h-9 px-4">Use this</button>
                  </form>
                )}
                <ConfirmButton
                  action={deleteKey.bind(null, k.provider)}
                  title={`Remove your ${PROVIDERS[k.provider].label} key?`}
                  description="The key is deleted right away and can't be restored (keys never go to the trash). You can paste it again any time."
                  confirmLabel="Remove key"
                >
                  Remove
                </ConfirmButton>
              </li>
            ))}
          </ul>
        )}
        <div className="card p-6 sm:p-8">
          <h3 className="mb-5 font-medium">{keys.length ? "Add or replace a key" : "Add a key"}</h3>
          <KeyForm />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="display text-2xl">Coach</h2>
        <ReplyDetailsToggle />
      </section>

      <section className="space-y-4">
        <h2 className="display text-2xl">Your data</h2>
        <div className="card flex flex-wrap items-center gap-4 p-6">
          <p className="flex-1 text-sm text-muted">Download every person, chat and analysis as JSON.</p>
          <a href="/api/export" className="btn-ghost">Export data</a>
        </div>
        <div className="card flex flex-wrap items-center gap-4 border-heart/30 p-6">
          <p className="flex-1 text-sm text-muted">Delete your account and everything in it. You have 30 days to change your mind (sign in and restore); after that it&apos;s erased for good.</p>
          <DeleteAccountButton />
        </div>
      </section>
    </div>
  );
}
