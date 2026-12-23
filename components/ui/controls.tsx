"use client";

import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";

export const Spinner = () => <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" />;

/** A button that shows it is working without changing size: the spinner covers the label. */
export function Button({ pending = false, disabled, className = "btn-primary", children, ...rest }: React.ComponentProps<"button"> & { pending?: boolean }) {
  return (
    <button {...rest} disabled={disabled || pending} aria-busy={pending || undefined} className={`relative ${className}`}>
      <span className={`inline-flex items-center gap-2 ${pending ? "opacity-0" : ""}`}>{children}</span>
      {pending && <span className="absolute inset-0 grid place-items-center"><Spinner /></span>}
    </button>
  );
}

/** The button of a plain <form action>: it knows by itself when the form is being sent. */
export function SubmitButton(props: React.ComponentProps<"button">) {
  return <Button {...props} pending={useFormStatus().pending} />;
}

export function CopyButton({ text, className = "btn-icon" }: { text: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1_500);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button
      type="button" className={className} aria-label={copied ? "Copied" : "Copy"} title="Copy"
      onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => toast.error("Couldn't copy. Select the text instead."))}
    >
      {copied ? <Check className="size-4 text-good" /> : <Copy className="size-4" />}
    </button>
  );
}

/** One of a few choices, all visible. Real radio buttons: arrow keys work. */
export function Segmented<T extends string>({ label, name, value, options, onChange }: {
  label: string; name: string; value: T; options: readonly (readonly [T, React.ReactNode])[]; onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-lg bg-fill p-0.5">
      {options.map(([v, text]) => (
        <label
          key={v}
          className="relative flex h-[calc(var(--ctl)-4px)] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm text-muted transition-[background-color,color,scale] duration-100 hover:text-fg active:scale-[.97] has-checked:bg-surface has-checked:font-medium has-checked:text-fg has-focus-visible:outline-2 has-focus-visible:outline-accent"
        >
          <input type="radio" name={name} className="absolute opacity-0" checked={value === v} onChange={() => onChange(v)} />
          {text}
        </label>
      ))}
    </div>
  );
}
