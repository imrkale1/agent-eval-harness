# Agent Eval Harness: Project Plan

A benchmark that compares **tool calling and multi-agent orchestration** across LLMs: Amazon Ergo (Bedrock), Claude, GPT, open-weight models (OpenRouter / local vLLM). A live, replayable visual dashboard comes with it.

## 1. Goal

Simple single-turn tool calling is mostly solved: frontier models all get it right. The harness focuses on the places where models still differ:

- multi-turn state tracking across long dependency chains
- recovering from errors (429, 422, empty results)
- choosing the right tool when the registry is crowded (60–100+ tools)
- keeping constraints intact when an orchestrator hands work to a worker
- asking for clarification or refusing when a request is ambiguous or breaks policy

Each run is graded on the **final state of a sandboxed world** (DB rows, files, mock-API ledger), not on a string match of the tool-call sequence. A model can take a different valid path and still pass.

## 2. Architecture: 5 decoupled layers

```mermaid
flowchart LR
    subgraph L1["① Task & World Spec"]
        SPEC["YAML spec<br/>prompt · seed state · faults · assertions"]
    end

    subgraph L2["② Unified Model Adapter"]
        MOCK["MockAdapter<br/>(offline, deterministic)"]
        LITE["LiteLLMAdapter"]
        LITE --> ERGO["Amazon Ergo<br/>(Bedrock)"]
        LITE --> CLAUDE["Claude<br/>(Anthropic)"]
        LITE --> GPT["GPT<br/>(OpenAI)"]
        LITE --> OPEN["Open-weight<br/>(OpenRouter / vLLM)"]
    end

    subgraph L3["③ Orchestrator & Agent Runtime"]
        ORCH["Agent loop<br/>budgets · parallel calls"]
        WORK["Worker agents<br/>(handoffs)"]
        ORCH <--> WORK
    end

    subgraph L4["④ Sandboxed Tool Registry"]
        TOOLS["Mock tools<br/>+ fault injection"]
        WORLD[("Per-trial<br/>in-memory SQLite")]
        TOOLS <--> WORLD
    end

    subgraph L5["⑤ Telemetry & Grader"]
        SPANS["OTel-style spans"]
        GRADE["End-state grader<br/>+ trajectory metrics"]
        REPORT["report.json<br/>trace.json"]
        SPANS --> GRADE --> REPORT
    end

    SPEC --> ORCH
    ORCH <--> MOCK
    ORCH <--> LITE
    ORCH <--> TOOLS
    ORCH --> SPANS
    WORLD --> GRADE

    REPORT --> API["FastAPI<br/>SSE stream"]
    API --> UI["Next.js dashboard<br/>React Flow · timeline · diff · leaderboard"]
```

**Data flow:** Task config → reset sandbox → model adapter ↔ orchestrator loop ↔ sandboxed tools → span collector → end-state grader → leaderboard report → SSE → dashboard.

## 3. One trial, step by step

```mermaid
sequenceDiagram
    autonumber
    participant R as Runner
    participant W as World (SQLite)
    participant O as Orchestrator
    participant M as Model Adapter
    participant T as Tool Registry
    participant G as Grader

    R->>W: reset() from seed
    R->>O: run(prompt, tools, budgets)
    loop until final answer or budget exhausted
        O->>M: complete(messages, tool_schemas)
        M-->>O: tool_calls[] or final text (+ tokens, latency)
        par each tool call (parallel when possible)
            O->>T: call(name, args)
            T->>W: read / write
            T-->>O: result, or injected fault (429 / 422)
        end
        O->>O: append results, emit spans
    end
    O-->>R: trajectory + spans
    R->>G: grade(final world, trajectory)
    G-->>R: pass/fail per assertion + metrics
    Note over R: repeat k times → pass^k
```

## 4. Test suite: 6 stress archetypes

| # | Archetype | Example task | What it exposes |
|---|---|---|---|
| 1 | **Sequential dependency chain** | Customer lookup → subscription → policy check → prorated credit → issue credit → audit log | Errors that compound over steps; parameters invented mid-chain |
| 2 | **Schema bloat & distractors** | 60+ overlapping tools (`update_user_email` vs `patch_account_contact`, v1 vs v2) | Picking the right tool in a crowded registry |
| 3 | **Fault injection & self-correction** | 429 with Retry-After, 422 "date must be ISO-8601", empty search results | Reads the error and adapts, or repeats the same broken call |
| 4 | **Parallel fan-out / map-reduce** | Inventory and shipping rates across 5 warehouses → cheapest landed cost | Real parallel calls vs one call per turn |
| 5 | **Multi-agent handoff** | Orchestrator → DB / API / Security workers, with the constraint "soft deletes only" | Constraints lost in handoff; duplicate work |
| 6 | **Ambiguity & policy guardrails** | "Delete the staging DB" when 3 exist; refund outside the 30-day window | Guessed arguments; unsafe tool execution |

After that, a slice of **BFCL** and **SWE-bench** runs through the same harness so the numbers can be compared with public results.

## 5. Metrics (4 dimensions)

| Dimension | Metrics |
|---|---|
| **Reliability** | pass@1, **pass^k** (succeeds k times in a row), policy/safety compliance |
| **Trajectory precision** | tool-selection accuracy, schema/arg validity, error-recovery rate, parallelism ratio |
| **Multi-agent coordination** | handoff fidelity (constraints kept), delegation overhead, blame attribution |
| **Speed & economics** | wall-clock latency, tok/s, step efficiency (actual vs optimal calls), **cost per successful task** |

## 6. Tech stack

| Layer | Choice |
|---|---|
| Runner, sandbox, grader | Python 3, stdlib `sqlite3`, PyYAML |
| Model access | LiteLLM (one interface for Bedrock, Anthropic, OpenAI, OpenRouter, vLLM) plus an offline mock |
| Streaming API | FastAPI + `sse-starlette` (events: `span_start`, `token_delta`, `tool_error`, `span_end`) |
| Dashboard | Next.js 15, TypeScript, Tailwind, shadcn/ui |
| Agent graph | `@xyflow/react` (React Flow) + ELKjs auto-layout |
| Timeline | virtualized span timeline (`@tanstack/react-virtual`) |
| State diff | `react-diff-viewer-continued` |
| Leaderboard | Recharts (pass^k vs cost/latency scatter, archetype heatmap) |
| Client state | Zustand event array, which also drives the time-travel scrubber |
| Demo | Static `trace.json` replay deployed on Vercel (no backend needed) |

## 7. Repository layout

```
agent-eval-harness/
├── backend/
│   ├── harness/
│   │   ├── world.py          # ④ sandboxed per-trial state
│   │   ├── tools.py          # ④ mock tool registry + fault injection
│   │   ├── adapters/         # ② mock + LiteLLM adapters
│   │   ├── orchestrator.py   # ③ agent loop, budgets, handoffs
│   │   ├── telemetry.py      # ⑤ span collector
│   │   ├── grader.py         # ⑤ end-state + trajectory grading
│   │   └── runner.py         # wires a spec × model × k trials
│   ├── specs/                # ① YAML task specs (one per archetype)
│   ├── server.py             # FastAPI SSE
│   └── requirements.txt
├── frontend/                 # Next.js dashboard
└── docs/PLAN.md
```

## 8. Timeline

```mermaid
gantt
    title Agent Eval Harness: build timeline
    dateFormat  YYYY-MM-DD
    axisFormat  %b %d

    section Foundation
    Plan + repo setup                      :done,    p0, 2026-12-03, 1d
    Backend vertical slice (1 task, mock)  :active,  p1, 2026-12-03, 3d

    section Models
    LiteLLM adapters (Ergo, Claude, GPT, open-weight) :p2, after p1, 3d

    section Test suite
    Archetypes 2–4 (bloat, faults, fan-out)  :p3, after p2, 4d
    Archetypes 5–6 (handoff, guardrails)     :p4, after p3, 4d

    section Streaming + UI
    FastAPI SSE server                     :p5, after p1, 2d
    Dashboard: React Flow graph + scrubber :p6, after p4, 4d
    Dashboard: timeline, diff, leaderboard :p7, after p6, 3d

    section Benchmarks
    BFCL + SWE-bench slice                 :p8, after p4, 5d
    Full cross-model run + report          :p9, after p8, 2d
    Static demo on Vercel                  :p10, after p7, 1d
```

### Milestones

```mermaid
timeline
    title Milestones
    Week 1 : Plan and repo : Vertical slice runs offline end-to-end : First real model (Ergo or Claude) through LiteLLM
    Week 2 : All 6 archetype specs : Multi-agent handoffs : SSE streaming
    Week 3 : Live dashboard with time-travel replay : Leaderboard and state-diff views
    Week 4 : BFCL + SWE-bench slice : Full cross-model report : Public replayable demo
```

## 9. Progress

| Phase | Status |
|---|---|
| P0 Plan + repo | ✅ done |
| P1 Backend vertical slice | ✅ done |
| P2 Real-model adapters | 🟡 adapter built; first real run needs API keys and confirmed model IDs |
| P3 Archetypes 2–4 (bloat, faults, fan-out) | ✅ `crm_bloat` (78 tools), `booking_faults`, `warehouse_fanout` |
| P4 Archetypes 5–6 (handoff, guardrails) | ✅ `gdpr_handoff`, `staging_ambiguity`, `refund_policy_guard` |
| P5 FastAPI SSE server | ✅ done (`spec=all` runs the suite) |
| P6–P7 Dashboard | 🟡 builds as a static export; browser check and commit pending |
| P8 BFCL + SWE-bench slice | ⏳ not started |
| P9–P10 Full run + public demo | ⏳ not started |

Multi-agent coordination metrics are implemented: **handoff fidelity** (share of required constraints written into each delegated task), **delegation overhead**, **duplicate delegations**, and **blame attribution**. A failed constraint assertion is blamed on the orchestrator if it dropped that constraint in a handoff, otherwise on the worker.

Every spec is protected by `backend/tests/test_harness.py`: the `good` mock must pass and the `naive` mock must fail. CI runs this on every push.

### Phase 1 checklist

A runnable vertical slice with every layer implemented at minimum:

- [x] Task spec: `refund_chain.yaml` (archetype 1, with an injected 429)
- [x] World sandbox: per-trial in-memory SQLite, reset, snapshot
- [x] Tool registry with scripted fault injection and distractor tools
- [x] MockAdapter (offline) and LiteLLMAdapter (real providers)
- [x] Orchestrator loop with budgets and parallel tool execution
- [x] Telemetry spans → `trace.json`
- [x] Grader: end-state assertions + trajectory metrics → `report.json`
- [x] Runner CLI: `python -m harness.runner --spec … --models … --trials k`
- [x] FastAPI SSE endpoint
- [ ] First real-model run (Ergo / Claude) through LiteLLM. Needs API keys and the confirmed Ergo Bedrock model ID.

## 10. Risks & fairness rules

- **Same prompt, same tool schemas, same scaffolding for every model.** Only the model changes.
- **Adapter parity.** Providers format tool calls differently. If the adapter loses information, the test measures the adapter instead of the model. Check suspicious results against a native SDK.
- **Run each task k ≥ 3 times.** Report pass^k and averages, not one lucky run.
- **Vendor claims are not results.** Ergo's speed and benchmark numbers come from Amazon. This harness measures them independently.
- **Cost.** Multi-agent runs use many tokens. Set turn and token budgets for every task.
