import Link from "next/link";

export const metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <div className="m-auto max-w-sm py-16 text-center">
      <h1 className="title">There&apos;s nothing here</h1>
      <p className="mt-2 text-muted">The page doesn&apos;t exist, or what was on it is in the trash.</p>
      <Link href="/dashboard" className="btn-ghost mt-5">Go to your people</Link>
    </div>
  );
}
