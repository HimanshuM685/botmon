import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { purgeDate } from "@/lib/trash";
import { restoreAccount } from "@/app/actions";
import { LocalDate } from "@/components/ui/local-date";
import { SubmitButton } from "@/components/ui/controls";
import { SignOutButton } from "@/components/sign-out-button";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account scheduled for deletion" };

export default async function RestoreAccount() {
  const { data } = await getSession();
  if (!data?.user) redirect("/");
  const row = await db.user.findUnique({ where: { id: data.user.id }, select: { deletedAt: true } });
  if (!row?.deletedAt) redirect("/dashboard");

  return (
    <main className="mx-auto grid min-h-dvh max-w-md place-items-center px-5 py-16">
      <div className="card w-full p-6 text-center">
        <h1 className="title">Your account is scheduled for deletion</h1>
        <p className="mt-3 text-muted">
          You can bring it all back until{" "}
          <strong className="text-fg"><LocalDate at={purgeDate(row.deletedAt)} options={{ dateStyle: "long" }} /></strong>.
          After that it will be permanently erased.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <form action={restoreAccount}><SubmitButton>Restore my account</SubmitButton></form>
          <SignOutButton className="btn-ghost">Keep it deleted</SignOutButton>
        </div>
      </div>
    </main>
  );
}
