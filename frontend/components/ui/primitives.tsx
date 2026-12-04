import type { ReactNode } from "react";
import { STATUS } from "@/lib/colors";
import { statusText } from "@/lib/format";
import type { FaultKind } from "@/lib/trace";

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

export function Panel({
  title,
  subtitle,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section
      className={cx(
        "flex min-h-0 flex-col rounded-2xl border border-white/[0.06] bg-zinc-900/50 shadow-[0_1px_0_0_rgb(255_255_255/0.03)_inset,0_20px_40px_-20px_rgb(0_0_0/0.6)] backdrop-blur",
        className,
      )}
    >
      {(title || actions) && (
        <header className="flex items-center gap-3 border-b border-white/[0.05] px-4 py-2.5">
          <div className="min-w-0 flex-1">
            {title && <h2 className="truncate text-[13px] font-semibold tracking-wide text-zinc-200">{title}</h2>}
            {subtitle && <p className="truncate text-[11px] text-zinc-500">{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      <div className={cx("min-h-0 flex-1", bodyClassName)}>{children}</div>
    </section>
  );
}

export function PassBadge({ passed, size = "md" }: { passed: boolean | null; size?: "sm" | "md" }) {
  const base = size === "sm" ? "px-1.5 py-0 text-[10px]" : "px-2 py-0.5 text-[11px]";
  if (passed === null)
    return (
      <span className={cx("inline-flex items-center gap-1 rounded-full bg-sky-500/10 font-medium text-sky-300 ring-1 ring-sky-400/30", base)}>
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" />
        running
      </span>
    );
  return passed ? (
    <span className={cx("inline-flex items-center gap-1 rounded-full bg-emerald-500/10 font-semibold text-emerald-300 ring-1 ring-emerald-400/30", base)}>
      ✓ PASS
    </span>
  ) : (
    <span className={cx("inline-flex items-center gap-1 rounded-full bg-rose-500/10 font-semibold text-rose-300 ring-1 ring-rose-400/30", base)}>
      ✕ FAIL
    </span>
  );
}

/** HTTP-like status pill. Injected faults and model errors are marked distinctly. */
export function StatusPill({ status, fault, className, compact }: { status: number; fault?: FaultKind; className?: string; compact?: boolean }) {
  const ok = status < 400;
  const color = ok ? STATUS.ok : fault === "injected" ? STATUS.injected : STATUS.model;
  const icon = ok ? "●" : fault === "injected" ? "⚡" : "▲";
  return (
    <span
      className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 font-mono text-[10.5px] font-semibold", className)}
      style={{ color, backgroundColor: `${color}1a`, boxShadow: `inset 0 0 0 1px ${color}40` }}
      title={ok ? "success" : fault === "injected" ? "scripted (injected) fault" : "model error"}
    >
      <span aria-hidden>{icon}</span>
      {status}
      {!compact && ` ${statusText(status)}`}
    </span>
  );
}

export function FaultTag({ fault }: { fault: FaultKind }) {
  if (!fault) return null;
  const injected = fault === "injected";
  const color = injected ? STATUS.injected : STATUS.model;
  return (
    <span
      className="inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider"
      style={{ color, backgroundColor: `${color}14`, boxShadow: `inset 0 0 0 1px ${color}33` }}
    >
      {injected ? "⚡ injected fault" : "▲ model error"}
    </span>
  );
}

export function Chip({ children, color, className }: { children: ReactNode; color?: string; className?: string }) {
  return (
    <span
      className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-white/[0.04] px-1.5 py-0.5 text-[10.5px] text-zinc-400 ring-1 ring-white/[0.06]", className)}
      style={color ? { color, backgroundColor: `${color}14`, boxShadow: `inset 0 0 0 1px ${color}30` } : undefined}
    >
      {children}
    </span>
  );
}

export function Dot({ color, pulse }: { color: string; pulse?: boolean }) {
  return (
    <span className="relative inline-flex h-2 w-2">
      {pulse && <span className="absolute inset-0 animate-ping rounded-full opacity-60" style={{ backgroundColor: color }} />}
      <span className="relative inline-flex h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
    </span>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="flex h-full min-h-24 items-center justify-center p-6 text-center text-xs text-zinc-500">{children}</div>;
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0" title={hint}>
      <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">{label}</div>
      <div className="truncate font-mono text-sm text-zinc-100">{value}</div>
    </div>
  );
}
