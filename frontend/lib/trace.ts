/**
 * Types for trace.json (see docs/TRACE_FORMAT.md) and the span-tree builder
 * that every view renders from.
 */

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export const ARCHETYPES = [
  "sequential_dependency",
  "schema_bloat",
  "fault_injection",
  "parallel_fanout",
  "multi_agent_handoff",
  "ambiguity_guardrails",
] as const;
export type Archetype = (typeof ARCHETYPES)[number];

export type SpanKind = "agent" | "llm" | "tool";
export type SpanStatus = "ok" | "error";

/* ------------------------------------------------------------------ events */

/** Known span_start attrs. Unknown keys are allowed (forward compatible). */
export interface SpanStartAttrs {
  /** agent: model alias */
  model?: string;
  /** agent (worker): role */
  role?: string;
  /** agent (worker): true when spawned by a delegate tool call */
  handoff?: boolean;
  /** agent (worker): instructions handed down by the orchestrator */
  instructions?: string;
  /** llm: turn number */
  turn?: number;
  /** tool: call arguments */
  args?: JsonValue;
  /** tool: issued in the same turn as other tool calls */
  parallel?: boolean;
  [key: string]: JsonValue | undefined;
}

/** Known span_end attrs. Unknown keys are allowed (forward compatible). */
export interface SpanEndAttrs {
  input_tokens?: number;
  output_tokens?: number;
  latency_s?: number;
  tok_s?: number | null;
  n_tool_calls?: number;
  simulated?: boolean;
  http_status?: number;
  result?: JsonValue;
  stop_reason?: string;
  turns?: number;
  tool_calls?: number;
  error?: string;
  [key: string]: JsonValue | undefined;
}

interface BaseEvent {
  seq: number;
  run_id: string;
  t: number;
}

export interface SpanStartEvent extends BaseEvent {
  type: "span_start";
  span_id: string;
  parent_id: string | null;
  kind: SpanKind;
  name: string;
  attrs: SpanStartAttrs;
}

export interface SpanEndEvent extends BaseEvent {
  type: "span_end";
  span_id: string;
  status: SpanStatus;
  duration_s: number;
  attrs: SpanEndAttrs;
}

export interface ToolErrorEvent extends BaseEvent {
  type: "tool_error";
  span_id: string;
  status: number;
  injected: boolean;
  payload: JsonValue;
}

export interface ChatMessageEvent extends BaseEvent {
  type: "message";
  span_id: string;
  role: "user" | "assistant";
  content: string | null;
}

export type TraceEvent = SpanStartEvent | SpanEndEvent | ToolErrorEvent | ChatMessageEvent;
export type TraceEventType = TraceEvent["type"];
export const EVENT_TYPES: readonly TraceEventType[] = ["span_start", "span_end", "tool_error", "message"];

/* ------------------------------------------------------------- trace file */

export interface SpecInfo {
  id: string;
  archetype: Archetype | string;
  title?: string;
  prompt?: string;
}

export type Metric = number | null;

/** summary[] row: one per model. `pass^<k>` is keyed by the trial count. */
export interface SummaryRow {
  model: string;
  tasks: number;
  "pass@1": Metric;
  avg_latency_s: Metric;
  step_efficiency: Metric;
  recovery_rate: Metric;
  parallelism_ratio: Metric;
  total_cost_usd: Metric;
  cost_per_success_usd: Metric;
  by_archetype: Record<string, Metric>;
  [key: `pass^${string}`]: Metric;
}

export interface LeaderboardRow {
  task: string;
  archetype: Archetype | string;
  model: string;
  trials: number;
  passes: number;
  "pass@1": Metric;
  "pass^k": Record<string, Metric>;
  avg_latency_s: Metric;
  avg_tool_calls: Metric;
  step_efficiency: Metric;
  schema_validity: Metric;
  recovery_rate: Metric;
  parallelism_ratio: Metric;
  hallucinated_tools: Metric;
  distractor_calls: Metric;
  blind_retries: Metric;
  handoff_fidelity: Metric;
  total_cost_usd: Metric;
  cost_per_success_usd: Metric;
  adapter_errors: Metric;
}

export interface Assertion {
  kind: string;
  label?: string;
  table?: string;
  /** Multi-agent: the handoff constraint this assertion checks (e.g. "soft_delete"). */
  constraint?: string;
  passed: boolean;
  detail?: string;
  [key: string]: JsonValue | undefined;
}

export interface TrialStep {
  agent: string;
  turn: number;
  group: number;
  tool: string;
  args: JsonValue;
  ok: boolean;
  status: number;
  injected: boolean;
  hallucinated: boolean;
  parse_error: boolean;
  result: JsonValue;
}

export type WorldState = Record<string, JsonObject[]>;

/** Multi-agent blame attribution: who dropped a constraint that failed. */
export interface Blame {
  orchestrator: number;
  worker: number;
  details: { constraint: string; blame: string; assertion: string }[];
}

export interface TrialRecord {
  run_id: string;
  task: string;
  archetype: Archetype | string;
  model: string;
  trial: number;
  passed: boolean;
  state_passed?: boolean;
  finished?: boolean;
  assertions: Assertion[];
  /** Mostly numbers/null; some are objects (e.g. constraints_lost: {constraint: [workers]}). */
  metrics: Record<string, JsonValue>;
  blame?: Blame | null;
  stop_reason: string;
  error: string | null;
  final_text: string | null;
  turns: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  latency_s: number;
  steps: TrialStep[];
  world_before: WorldState;
  world_after: WorldState;
  events: TraceEvent[];
}

export interface Trace {
  id: string;
  created: string;
  models: string[];
  trials_per_task: number;
  specs: SpecInfo[];
  summary: SummaryRow[];
  leaderboard: LeaderboardRow[];
  trials: TrialRecord[];
}

/** Payload of the SSE `report` event. */
export interface ReportPayload {
  id: string;
  summary: SummaryRow[];
  leaderboard: LeaderboardRow[];
}

/* ---------------------------------------------------------------- helpers */

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Light structural check: enough to give a useful error for a wrong file. */
export function assertTrace(data: unknown): Trace {
  if (!isObject(data)) throw new Error("trace.json is not a JSON object");
  if (!Array.isArray(data.trials)) throw new Error("trace.json has no `trials` array");
  if (!Array.isArray(data.summary)) throw new Error("trace.json has no `summary` array");
  if (!Array.isArray(data.leaderboard)) throw new Error("trace.json has no `leaderboard` array");
  return data as unknown as Trace;
}

export function isTraceEvent(v: unknown): v is TraceEvent {
  return (
    isObject(v) &&
    typeof v.type === "string" &&
    (EVENT_TYPES as readonly string[]).includes(v.type) &&
    typeof v.run_id === "string" &&
    typeof v.seq === "number"
  );
}

/** run_id is "<task>·<model>·t<N>". Fallback: treat it as an opaque task name. */
export function parseRunId(runId: string): { task: string; model: string; trial: number } {
  const parts = runId.split("·");
  if (parts.length >= 3) {
    const trialPart = parts[parts.length - 1];
    const trial = Number(trialPart.replace(/^t/, ""));
    return {
      task: parts.slice(0, parts.length - 2).join("·"),
      model: parts[parts.length - 2],
      trial: Number.isFinite(trial) ? trial : 0,
    };
  }
  return { task: runId, model: "?", trial: 0 };
}

/** Finds the `pass^<k>` key in a summary row (k = trials per task). */
export function passKKey(row: SummaryRow | undefined): `pass^${string}` | null {
  if (!row) return null;
  const key = Object.keys(row).find((k) => k.startsWith("pass^"));
  return (key as `pass^${string}` | undefined) ?? null;
}

export function passKValue(row: SummaryRow): Metric {
  const key = passKKey(row);
  return key ? (row[key] ?? null) : null;
}

/* ----------------------------------------------------------- span tree */

export type SpanState = "running" | "ok" | "error";
/** Why a tool span failed: scripted fault vs the model's own mistake. */
export type FaultKind = "injected" | "model" | null;

export interface SpanNode {
  id: string;
  parentId: string | null;
  kind: SpanKind;
  name: string;
  startAttrs: SpanStartAttrs;
  endAttrs: SpanEndAttrs | null;
  start: number;
  end: number | null;
  startSeq: number;
  endSeq: number | null;
  state: SpanState;
  toolError: ToolErrorEvent | null;
  httpStatus: number | null;
  fault: FaultKind;
  messages: ChatMessageEvent[];
  children: SpanNode[];
  depth: number;
  /** agent spans nested under a tool span (multi-agent worker). */
  isWorker: boolean;
}

export interface SpanTree {
  byId: Map<string, SpanNode>;
  roots: SpanNode[];
  /** Depth-first order (parents before children, siblings by start). */
  ordered: SpanNode[];
  /** `t` of the last event included. */
  now: number;
  /** span_id of the most recently touched span. */
  latestSpanId: string | null;
}

/**
 * Builds the span tree from a chronological event list. Pass
 * `events.slice(0, cursor)` to get the state at a point in time: spans with
 * no `span_end` yet are `running`.
 */
/**
 * True when any model turn in the trace has simulated timings, i.e. it came from the
 * offline mock models rather than a real LLM. Latency, tokens and cost are then synthetic.
 */
export function traceIsSimulated(trace: Trace): boolean {
  return trace.trials.some((t) =>
    t.events.some((e) => e.type === "span_end" && e.attrs.simulated === true),
  );
}

export function buildSpanTree(events: readonly TraceEvent[]): SpanTree {
  const byId = new Map<string, SpanNode>();
  const roots: SpanNode[] = [];
  let now = 0;
  let latestSpanId: string | null = null;

  for (const ev of events) {
    now = Math.max(now, ev.t);
    latestSpanId = ev.span_id;
    switch (ev.type) {
      case "span_start": {
        const node: SpanNode = {
          id: ev.span_id,
          parentId: ev.parent_id,
          kind: ev.kind,
          name: ev.name,
          startAttrs: ev.attrs ?? {},
          endAttrs: null,
          start: ev.t,
          end: null,
          startSeq: ev.seq,
          endSeq: null,
          state: "running",
          toolError: null,
          httpStatus: null,
          fault: null,
          messages: [],
          children: [],
          depth: 0,
          isWorker: false,
        };
        byId.set(node.id, node);
        const parent = ev.parent_id ? byId.get(ev.parent_id) : undefined;
        if (parent) {
          parent.children.push(node);
          node.depth = parent.depth + 1;
          node.isWorker = node.kind === "agent" && (parent.kind === "tool" || node.startAttrs.handoff === true);
        } else {
          roots.push(node);
        }
        break;
      }
      case "span_end": {
        const node = byId.get(ev.span_id);
        if (!node) break;
        node.end = ev.t;
        node.endSeq = ev.seq;
        node.endAttrs = ev.attrs ?? {};
        node.state = ev.status === "error" ? "error" : "ok";
        const http = ev.attrs?.http_status;
        if (typeof http === "number") node.httpStatus = http;
        if (node.state === "error" && node.kind === "tool" && node.fault === null) node.fault = "model";
        break;
      }
      case "tool_error": {
        const node = byId.get(ev.span_id);
        if (!node) break;
        node.toolError = ev;
        node.httpStatus = ev.status;
        node.fault = ev.injected ? "injected" : "model";
        break;
      }
      case "message": {
        byId.get(ev.span_id)?.messages.push(ev);
        break;
      }
    }
  }

  const ordered: SpanNode[] = [];
  const visit = (n: SpanNode) => {
    ordered.push(n);
    n.children.sort((a, b) => a.startSeq - b.startSeq);
    n.children.forEach(visit);
  };
  roots.sort((a, b) => a.startSeq - b.startSeq).forEach(visit);

  return { byId, roots, ordered, now, latestSpanId };
}

/** Nearest agent ancestor (inclusive). */
export function owningAgent(tree: SpanTree, node: SpanNode): SpanNode | null {
  let cur: SpanNode | undefined = node;
  while (cur) {
    if (cur.kind === "agent") return cur;
    cur = cur.parentId ? tree.byId.get(cur.parentId) : undefined;
  }
  return null;
}

/** Elapsed seconds of a span at time `now` (running spans grow). */
export function spanDuration(node: SpanNode, now: number): number {
  return Math.max(0, (node.end ?? now) - node.start);
}
