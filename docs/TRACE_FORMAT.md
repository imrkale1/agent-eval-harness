# trace.json format

`trace.json` is written by `python -m harness.runner` and by the server (`out/runs/<id>/trace.json`). The dashboard replays it without a backend. The live SSE stream sends the same `events` one at a time.

## Top level

```jsonc
{
  "id": "20261203-142233-ab12",
  "created": "2026-12-03T14:22:33",
  "models": ["mock-good", "mock-naive"],
  "trials_per_task": 3,
  "specs": [{ "id": "refund_chain_v1", "archetype": "sequential_dependency", "title": "...", "prompt": "..." }],
  "summary": [ /* one row per model across all tasks (see below) */ ],
  "leaderboard": [ /* one row per (task, model) */ ],
  "trials": [ /* one entry per (task, model, trial) */ ]
}
```

`archetype` is one of: `sequential_dependency`, `schema_bloat`, `fault_injection`, `parallel_fanout`, `multi_agent_handoff`, `ambiguity_guardrails`.

### `summary[]` (headline leaderboard)

`model, tasks, pass@1, pass^<k>, avg_latency_s, step_efficiency, recovery_rate, parallelism_ratio, total_cost_usd, cost_per_success_usd, by_archetype: {archetype: pass@1}`

### `leaderboard[]` (per task × model)

`task, archetype, model, trials, passes, pass@1, pass^k: {"1": x, "2": y, ...}, avg_latency_s, avg_tool_calls, step_efficiency, schema_validity, recovery_rate, parallelism_ratio, hallucinated_tools, distractor_calls, blind_retries, handoff_fidelity, total_cost_usd, cost_per_success_usd, adapter_errors`

Any metric may be `null` when it doesn't apply. For example, `recovery_rate` is null when no fault was injected.

### `trials[]`

```jsonc
{
  "run_id": "refund_chain_v1·mock-good·t1",
  "task": "refund_chain_v1", "archetype": "...", "model": "mock-good", "trial": 1,
  "passed": true, "state_passed": true, "finished": true,
  "assertions": [{ "kind": "db_row_exists", "table": "credits", "label": "...", "passed": true, "detail": "..." }],
  "metrics": { "tool_calls": 7, "step_efficiency": 0.857, "recovery_rate": 1.0, "parallelism_ratio": 0.0, ... },
  "stop_reason": "final",            // final | max_turns | max_tool_calls | adapter_error
  "error": null,
  "final_text": "Refund processed ...",
  "turns": 8, "input_tokens": 0, "output_tokens": 0, "cost_usd": 0.0, "latency_s": 2.38,
  "steps": [{ "agent": "orchestrator", "turn": 5, "group": 5, "tool": "issue_credit", "args": {...},
              "ok": false, "status": 429, "injected": true, "hallucinated": false,
              "parse_error": false, "result": {...} }],
  "world_before": { "<table>": [ {row}, ... ] },
  "world_after":  { "<table>": [ {row}, ... ] },
  "events": [ /* chronological, see below */ ]
}
```

## Events

Each trial has its own clock: `t` is seconds since that trial started. Mock runs use a simulated clock, so durations still look realistic. `seq` is the order within the trial.

| type | fields |
|---|---|
| `span_start` | `span_id, parent_id, kind, name, attrs` |
| `span_end` | `span_id, status ("ok" \| "error"), duration_s, attrs` |
| `tool_error` | `span_id, status (HTTP-like int), injected (bool), payload` |
| `message` | `span_id, role ("user" \| "assistant"), content` |

All events also carry `seq, run_id, t`.

`llm` span `span_end` attrs include `route` (e.g. `"fast"` or `"strong"`) **only** when the model is a routed system (`system:<router>:<fast>:<strong>`). Plain models omit it.

### Span kinds and nesting

```
agent  (name = role, e.g. "orchestrator";        attrs: model)
 └─ llm   (name = "<model> · turn N";            end attrs: input_tokens, output_tokens, latency_s, tok_s, n_tool_calls, simulated)
     └─ tool  (name = tool name;                 start attrs: args, parallel; end attrs: http_status, result)
         └─ agent  (multi-agent only: a worker,  attrs: model, role, handoff: true, instructions)
             └─ llm → tool → ...                 (the worker's own loop)
```

- Tool spans under the same `llm` span with `attrs.parallel = true` were issued in one turn. Draw them as a fan-out.
- In `multi_agent_handoff` tasks the orchestrator calls a `delegate` tool. Each worker shows up as an `agent` span nested under that tool span. The agent graph should draw orchestrator → worker edges from that nesting.
- A `tool_error` with `injected: true` is a scripted fault (429, 422, ...). With `injected: false` it is the model's own mistake (bad args, unknown tool, 404).

### Time travel

Events are already in chronological order, so the state at cursor `i` is `events.slice(0, i)`. A span is active if it has started and has no matching `span_end` yet.
