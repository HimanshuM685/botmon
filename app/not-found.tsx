import NotFound from "./(app)/not-found";

export { metadata } from "./(app)/not-found";

export default function RootNotFound() {
  return <main className="flex min-h-dvh px-4"><NotFound /></main>;
}
