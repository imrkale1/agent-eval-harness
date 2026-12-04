"use client";

import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { memo } from "react";
import { KIND_COLOR, STATUS, faultColor } from "@/lib/colors";
import { fmtSec, fmtTokens } from "@/lib/format";
import type { FaultKind } from "@/lib/trace";
import { StatusPill, cx } from "@/components/ui/primitives";

export type Visual = "pending" | "running" | "ok" | "error";

type CommonData = {
  visual: Visual;
  /** Not yet started at the cursor; drawn faint (or hidden). */
  ghost: boolean;
  selected: boolean;
  /** Touched by the most recent event. */
  latest: boolean;
};

export type AgentNodeData = CommonData & {
  role: string;
  model?: string;
  worker: boolean;
  turns: number;
  activeTurn?: number;
  tokensIn: number;
  tokensOut: number;
  toolCalls: number;
  stopReason?: string;
  instructions?: string;
  error?: string;
};

export type ToolNodeData = CommonData & {
  name: string;
  turn?: number;
  fault: FaultKind;
  httpStatus: number | null;
  parallel: boolean;
  argsPreview: string;
  durationS: number | null;
};

export type FanoutNodeData = CommonData & {
  turn?: number;
  fault: FaultKind;
  total: number;
  started: number;
};

export type AgentFlowNode = Node<AgentNodeData, "agent">;
export type ToolFlowNode = Node<ToolNodeData, "tool">;
export type FanoutFlowNode = Node<FanoutNodeData, "fanout">;
export type FlowNode = AgentFlowNode | ToolFlowNode | FanoutFlowNode;

function visualColor(v: Visual, fault: FaultKind = null): string {
  switch (v) {
    case "running":
      return STATUS.running;
    case "ok":
      return STATUS.ok;
    case "error":
      return faultColor(fault ?? "model");
    default:
      return STATUS.muted;
  }
}

function frameStyle(d: CommonData, color: string) {
  return {
    borderColor: d.ghost ? "rgb(63 63 70 / 0.6)" : `${color}80`,
    boxShadow: d.selected
      ? `0 0 0 2px #a5b4fc, 0 10px 30px -10px ${color}80`
      : d.latest && !d.ghost
        ? `0 0 0 1px ${color}, 0 0 24px -2px ${color}90`
        : `0 10px 30px -14px ${color}66`,
  };
}

const handleCls = "!h-1.5 !w-1.5 !border-0 !bg-zinc-600";

function VisualLabel({ v, fault }: { v: Visual; fault?: FaultKind }) {
  const color = visualColor(v, fault ?? null);
  const label = v === "running" ? "running" : v === "ok" ? "ok" : v === "error" ? (fault === "injected" ? "fault" : "error") : "pending";
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider" style={{ color }}>
      <span className={cx("h-1.5 w-1.5 rounded-full", v === "running" && "animate-pulse")} style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}

export const AgentNode = memo(function AgentNode({ data }: NodeProps<AgentFlowNode>) {
  const color = data.visual === "pending" ? STATUS.muted : data.visual === "ok" ? KIND_COLOR.agent : visualColor(data.visual);
  return (
    <div
      className={cx(
        "w-[260px] rounded-xl border bg-zinc-950/90 px-3 py-2.5 backdrop-blur",
        data.visual === "running" && !data.ghost && "animate-pulse-ring",
        data.ghost && "opacity-20 grayscale",
      )}
      style={frameStyle(data, color)}
      title={data.instructions ? `Instructions: ${data.instructions}` : undefined}
    >
      <Handle type="target" position={Position.Left} className={handleCls} />
      <div className="flex items-center gap-2">
        <div
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm"
          style={{ backgroundColor: `${KIND_COLOR.agent}22`, color: KIND_COLOR.agent }}
          aria-hidden
        >
          {data.worker ? "◇" : "◆"}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[13px] font-semibold text-zinc-100">{data.role}</span>
            {data.worker && (
              <span className="rounded bg-violet-500/15 px-1 text-[9px] font-bold uppercase tracking-wider text-violet-300">worker</span>
            )}
          </div>
          <div className="truncate font-mono text-[10.5px] text-zinc-500">{data.model ?? "agent"}</div>
        </div>
        <VisualLabel v={data.visual} />
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 font-mono text-[10px] text-zinc-400">
        {data.visual === "running" && data.activeTurn !== undefined ? (
          <span className="text-sky-300">thinking · turn {data.activeTurn}</span>
        ) : (
          <span>
            {data.turns} turns · {data.toolCalls} calls
          </span>
        )}
        <span title="input → output tokens">
          {fmtTokens(data.tokensIn)}→{fmtTokens(data.tokensOut)} tok
        </span>
      </div>
      {data.error && <div className="mt-1 truncate text-[10px] text-rose-300">{data.error}</div>}
      {data.stopReason && data.stopReason !== "final" && (
        <div className="mt-1 text-[10px] text-rose-300">stop: {data.stopReason}</div>
      )}
      <Handle type="source" position={Position.Right} className={handleCls} />
    </div>
  );
});

export const ToolNode = memo(function ToolNode({ data }: NodeProps<ToolFlowNode>) {
  const color = visualColor(data.visual, data.fault);
  return (
    <div
      className={cx(
        "w-[224px] rounded-xl border bg-zinc-950/90 px-3 py-2 backdrop-blur",
        data.visual === "running" && !data.ghost && "animate-pulse-ring",
        data.ghost && "opacity-20 grayscale",
      )}
      style={frameStyle(data, color)}
    >
      <Handle type="target" position={Position.Left} className={handleCls} />
      <div className="flex items-center gap-2">
        <span className="font-mono text-[11px]" style={{ color: KIND_COLOR.tool }} aria-hidden>
          ƒ
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-[12px] font-semibold text-zinc-100">{data.name}</span>
        {data.turn !== undefined && <span className="font-mono text-[9.5px] text-zinc-500">t{data.turn}</span>}
      </div>
      <div className="mt-0.5 truncate font-mono text-[10px] text-zinc-500">{data.argsPreview || "()"}</div>
      <div className="mt-1.5 flex items-center gap-1.5">
        {data.httpStatus !== null ? (
          <StatusPill status={data.httpStatus} fault={data.fault} compact={data.visual === "error"} />
        ) : (
          <VisualLabel v={data.visual} fault={data.fault} />
        )}
        {data.visual === "error" && (
          <span className="text-[9.5px] font-bold uppercase tracking-wider" style={{ color: faultColor(data.fault ?? "model") }}>
            {data.fault === "injected" ? "injected" : "model error"}
          </span>
        )}
        {data.parallel && <span className="rounded bg-sky-500/10 px-1 text-[9px] font-semibold uppercase text-sky-300">∥</span>}
        {data.durationS !== null && <span className="ml-auto font-mono text-[9.5px] text-zinc-500">{fmtSec(data.durationS)}</span>}
      </div>
    </div>
  );
});

export const FanoutNode = memo(function FanoutNode({ data }: NodeProps<FanoutFlowNode>) {
  const color = visualColor(data.visual, data.fault);
  return (
    <div
      className={cx(
        "flex h-[40px] w-[132px] items-center justify-center gap-1.5 rounded-full border bg-zinc-950/90 text-[10.5px]",
        data.ghost && "opacity-20",
        data.visual === "running" && !data.ghost && "animate-pulse-ring",
      )}
      style={frameStyle(data, color)}
      title="Parallel tool calls issued in one model turn"
    >
      <Handle type="target" position={Position.Left} className={handleCls} />
      <span className="font-semibold text-sky-300">∥ fan-out</span>
      <span className="font-mono text-zinc-400">×{data.total}</span>
      <Handle type="source" position={Position.Right} className={handleCls} />
    </div>
  );
});

export const nodeTypes = { agent: AgentNode, tool: ToolNode, fanout: FanoutNode };
