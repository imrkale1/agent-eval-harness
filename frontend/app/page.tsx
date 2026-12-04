"use client";

import { GraderPanel } from "@/components/grader/GraderPanel";
import { AgentGraph } from "@/components/graph/AgentGraph";
import { LiveForm } from "@/components/live/LiveForm";
import { TrialPicker } from "@/components/picker/TrialPicker";
import { Scrubber } from "@/components/scrubber/Scrubber";
import { EventStream } from "@/components/stream/EventStream";
import { SpanTimeline } from "@/components/timeline/SpanTimeline";
import { StateDiff } from "@/components/diff/StateDiff";
import { TrialHeader } from "@/components/TrialHeader";
import { useDashboard } from "@/lib/store";

export default function ReplayPage() {
  const mode = useDashboard((s) => s.mode);
  const hasTrial = useDashboard((s) => s.selectedRunId !== null);
  const trialCount = useDashboard((s) => s.trialOrder.length);

  return (
    <div className="grid gap-4 lg:grid-cols-[290px_minmax(0,1fr)]">
      <aside className="space-y-3 lg:sticky lg:top-[72px] lg:max-h-[calc(100vh-88px)] lg:self-start lg:overflow-y-auto lg:pr-1">
        {mode === "live" && <LiveForm />}
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Trials</h2>
          <span className="font-mono text-[10.5px] text-zinc-600">{trialCount}</span>
        </div>
        <TrialPicker />
        <p className="px-1 text-[10.5px] leading-relaxed text-zinc-600">
          <kbd className="rounded bg-white/5 px-1">space</kbd> play/pause · <kbd className="rounded bg-white/5 px-1">←</kbd>
          <kbd className="ml-0.5 rounded bg-white/5 px-1">→</kbd> step · <kbd className="rounded bg-white/5 px-1">shift</kbd> ×10
        </p>
      </aside>

      <div className="min-w-0 space-y-4">
        {!hasTrial ? (
          <div className="flex h-[50vh] items-center justify-center rounded-2xl border border-dashed border-white/10 text-sm text-zinc-500">
            {mode === "live" ? "Start a live run to stream trials here." : "No trial selected."}
          </div>
        ) : (
          <>
            <TrialHeader />
            <Scrubber />
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
              <div className="h-[520px]">
                <AgentGraph />
              </div>
              <div className="h-[520px]">
                <EventStream />
              </div>
            </div>
            <SpanTimeline />
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="h-[440px]">
                <GraderPanel />
              </div>
              <div className="h-[440px]">
                <StateDiff />
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
