/** Initials on a neutral disc. */
export function Avatar({ name, className = "size-6 text-[11px]" }: { name: string; className?: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0]?.toUpperCase()).join("");
  return <span aria-hidden className={`grid shrink-0 place-items-center rounded-full bg-fill font-semibold text-muted ${className}`}>{initials}</span>;
}
