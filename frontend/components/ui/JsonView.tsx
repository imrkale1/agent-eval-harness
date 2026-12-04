"use client";

import { useState, type ReactNode } from "react";
import type { JsonValue } from "@/lib/trace";
import { jsonPreview } from "@/lib/format";

function Highlighted({ value }: { value: JsonValue }) {
  const text = JSON.stringify(value, null, 2) ?? "undefined";
  // Tiny tokenizer: keys, strings, numbers, literals.
  const parts: ReactNode[] = [];
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|\b(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b|\b(true|false|null)\b/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1]) {
      parts.push(
        <span key={i++} className={m[2] ? "text-sky-300" : "text-emerald-300"}>
          {m[1]}
        </span>,
      );
      if (m[2]) parts.push(m[2]);
    } else if (m[3]) {
      parts.push(
        <span key={i++} className="text-amber-300">
          {m[3]}
        </span>,
      );
    } else if (m[4]) {
      parts.push(
        <span key={i++} className="text-fuchsia-300">
          {m[4]}
        </span>,
      );
    }
    last = re.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

/** Collapsible JSON block with a one-line preview when closed. */
export function JsonView({
  label,
  value,
  defaultOpen = false,
  tone = "zinc",
}: {
  label: string;
  value: JsonValue | undefined;
  defaultOpen?: boolean;
  tone?: "zinc" | "rose" | "amber";
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (value === undefined) return null;
  const toneCls =
    tone === "rose" ? "border-rose-500/20 bg-rose-500/[0.04]" : tone === "amber" ? "border-amber-500/20 bg-amber-500/[0.04]" : "border-white/[0.05] bg-black/30";
  return (
    <div className={`rounded-lg border ${toneCls} text-[11px]`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-2 py-1 text-left text-zinc-400 hover:text-zinc-200"
        aria-expanded={open}
      >
        <span className={`inline-block text-[9px] transition-transform ${open ? "rotate-90" : ""}`}>▶</span>
        <span className="font-semibold uppercase tracking-wider text-[9.5px] text-zinc-500">{label}</span>
        {!open && <span className="truncate font-mono text-zinc-400">{jsonPreview(value, 90)}</span>}
      </button>
      {open && (
        <pre className="max-h-72 overflow-auto px-3 pb-2 font-mono leading-relaxed text-zinc-300">
          <Highlighted value={value} />
        </pre>
      )}
    </div>
  );
}
