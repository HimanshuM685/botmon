import { requireUser } from "@/lib/auth/server";
import { KeyForm } from "@/components/key-form";

export const metadata = { title: "Connect your AI" };

export default async function Onboarding() {
  await requireUser();
  return (
    <div className="arrive mx-auto w-full max-w-xl">
      <h1 className="title">Connect your AI</h1>
      <p className="mt-2 text-muted">
        botmon runs on your own AI key, so you stay in control of cost and data. The fastest way is a free Gemini key: open Google AI Studio, click Create API key, and paste it here.
      </p>
      <div className="card mt-6 p-5 sm:p-6"><KeyForm next="/dashboard" /></div>
      <p className="mt-4 text-[13px] text-dim">A Google AI Pro or Gemini app subscription can&apos;t be used by other apps. Google only allows API keys for that.</p>
    </div>
  );
}
