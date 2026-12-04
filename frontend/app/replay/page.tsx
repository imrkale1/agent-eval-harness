"use client";

import { useState } from "react";
import { OpenTraceButton } from "@/components/AppShell";
import { StateDiff } from "@/components/diff/StateDiff";
import { GraderPanel } from "@/components/grader/GraderPanel";
import { AgentGraph } from "@/components/graph/AgentGraph";
import { LiveForm } from "@/components/live/LiveForm";
import { TrialSelect } from "@/components/picker/TrialSelect";
import { RoutingLane } from "@/components/routing/RoutingLane";
import { Scrubber } from "@/components/scrubber/Scrubber";
import { EventStream } from "@/components/stream/EventStream";
import { SpanTimeline } from "@/components/timeline/SpanTimeline";
import { TrialHeader } from "@/components/TrialHeader";
import { CARD, PageHeader, Segmented, cx } from "@/components/ui/primitives";
import { useDashboard } from "@/lib/store";

type Detail = "grader" | "timeline" | "diff";
const DETAILS: { value: Detail; label: string }[] = [
  { value: "grader", label: "Grader" },
  { value: "timeline", label: "Timeline" },
  { value: "diff", label: "World diff" },
];

export default function ReplayPage() {
  const mode = useDashboard((s) => s.mode);
  const hasTrial = useDashboard((s) => s.selectedRunId !== null);
  const [detail, setDetail] = useState<Detail>("grader");
  const live = mode === "live";

  return (
    <div className="space-y-6">
      <PageHeader
        title={live ? "Live run" : "Replay"}
        subtitle={live ? "Stream a run from the backend as it happens." : "Step through every model turn, tool call and fault."}
        action={live ? undefined : <OpenTraceButton />}
      />

      <div className={cx("grid gap-5", live && "lg:grid-cols-[300px_minmax(0,1fr)]")}>
        {live && (
          <aside className="lg:sticky lg:top-6 lg:self-start">
            <LiveForm />
          </aside>
        )}

        <div className="min-w-0 space-y-5">
          <TrialSelect />
          {!hasTrial ? (
            <div className={cx(CARD, "flex h-[40vh] items-center justify-center text-sm text-zinc-500")}>
              {live ? "Start a live run to stream trials here." : "No trial selected."}
            </div>
          ) : (
            <>
              <TrialHeader />
              <Scrubber />
              <RoutingLane />
              <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
                <div className="h-[520px]">
                  <AgentGraph />
                </div>
                <div className="h-[520px]">
                  <EventStream />
                </div>
              </div>
              <div className="space-y-3">
                <Segmented label="Trial details" value={detail} options={DETAILS} onChange={setDetail} />
                {detail === "timeline" ? (
                  <SpanTimeline />
                ) : (
                  <div className="h-[460px]">{detail === "grader" ? <GraderPanel /> : <StateDiff />}</div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
