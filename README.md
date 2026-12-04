<p align="center"><img src="docs/logo.svg" alt="Agent Eval Harness" width="420"></p>

# Agent Eval Harness

<p align="center">
  <a href="https://youtu.be/3xUHOpIfq44"><img src="docs/video/launch-preview.gif" alt="Agent Eval Harness explainer: a router sends each step to a fast or strong model" width="720"></a>
  <br><b><a href="https://youtu.be/3xUHOpIfq44">Watch the 1-minute explainer on YouTube</a></b>
</p>

<p align="center">
  <img src="docs/video/ui-tour.gif" alt="Dashboard tour: leaderboard, replay, routing lane, overview" width="720">
  <br><sub>The dashboard: leaderboard, replay, routing lane and overview.</sub>
</p>

Benchmark **tool calling and multi-agent orchestration** across LLMs: Amazon Ergo, Claude, GPT, and open-weight models. Each run is graded on the **final state of a sandboxed world**, not on matching an exact tool-call script.

See **[docs/PLAN.md](docs/PLAN.md)** for the architecture, test archetypes, metrics, and timeline.

## Status

All six archetypes are implemented: **7 tasks**, each verified to separate a good agent from a naive one (see `backend/specs/`). Real-model runs, the dashboard, BFCL and SWE-bench are next, tracked in [GitHub Issues](../../issues). Contributors (and their Claude Code) should read [CLAUDE.md](CLAUDE.md) first.

The pipeline:

- task spec → per-trial sandbox (in-memory SQLite) → model adapter → agent loop → mock tools with fault injection → end-state grader → `report.json` + `trace.json`
- FastAPI server that streams span events over SSE
- an offline `MockAdapter` (profiles `good` / `naive`), so you can run everything without API keys
- `LiteLLMAdapter` for real models (Bedrock, Anthropic, OpenAI, OpenRouter, vLLM)

## Showcase

The screenshots below come from a real harness run on the **offline mock models**: 5 contestants, 8 tasks, 3 trials each (120 graded trials). No API keys were used, so latency and tokens are simulated and the results show how the harness grades and compares, not how any real model performs.

| Contestant | What it is | pass@1 / pass^3 |
|---|---|---|
| `mock-good` | scripted agent that solves every task correctly | 100% |
| `mock-naive` | scripted agent that makes each task's characteristic mistake | 0% |
| `system:strong:mock-naive:mock-good` | routed system that always picks the strong tier | 100% |
| `system:escalate:mock-naive:mock-good` | routed system: strong model to plan and after a tool error, fast model otherwise | 38% |
| `system:fast:mock-naive:mock-good` | routed system that always picks the fast tier | 0% |

`system:escalate` rescues the tasks that fail loudly (rate limits, handoffs) but misses silent mistakes such as the arithmetic in `expense_audit`. An error-based rule is not a difficulty signal, which is what the decision nodes in `harness/system/` are meant to supply.

**Leaderboard**: summary, reliability trade-off and pass rate by archetype.

![Leaderboard](docs/screenshots/leaderboard.png)

**Replay**: step through every turn, tool call and injected fault of one trial (here a 429 on `book_appointment`).

![Replay](docs/screenshots/replay.png)

**Overview**: one card per contestant with a pass/fail bar per task.

![Overview](docs/screenshots/overview.png)

The dashboard lives in `frontend/` (PR in review). Run `npm run dev` there to replay any `trace.json`.

## Explainer video

A 59-second explainer with voiceover ([YouTube](https://youtu.be/3xUHOpIfq44), or the file at [`docs/video/launch-paper.mp4`](docs/video/launch-paper.mp4)), plus a 13-second silent [UI tour](docs/video/ui-tour.mp4) of the dashboard. It is built as paper cut-out animation with [Remotion](https://www.remotion.dev) in `video/`. It walks through the router, the harness, the numbers and the five-contestant race. Every number comes from the harness run above (scripted reference agents, no real models yet).

| | |
|---|---|
| ![Routing](docs/screenshots/paper-route.jpg) | ![Race](docs/screenshots/paper-race.jpg) |
| A router sends each step to the fast or strong model; a 429 bounces the call and escalates it | The five contestants race across the 8 tasks |
| ![Stats](docs/screenshots/paper-stats.jpg) | ![Leaderboard](docs/screenshots/paper-table.jpg) |
| By the numbers | Final leaderboard |

```bash
cd video && npm install
npx remotion studio src/entry-paper.ts                            # preview in Remotion Studio
npx remotion render src/entry-paper.ts LaunchPaper out/launch.mp4 # render the paper-style cut
```

Rendering gives a silent video; the committed MP4 has the narration added.

## How it works

```mermaid
flowchart LR
    Spec[Task spec YAML] --> Runner[runner]
    Runner --> World[(Sandbox world<br/>in-memory SQLite)]
    Runner --> Orch[Orchestrator<br/>agent loop]
    Orch <--> Adapter[Model adapter<br/>Mock / LiteLLM]
    Orch <--> Tools[Mock tools<br/>fault injection]
    Tools --> World
    Orch --> Telemetry[Telemetry spans]
    World --> Grader[End-state grader]
    Orch --> Grader
    Grader --> Report[report.json]
    Telemetry --> Trace[trace.json / SSE]
```

## Quick start

```bash
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m harness.runner --spec specs/refund_chain.yaml --models mock-good mock-naive --trials 3
```

```
model               pass@1   pass^k   calls   eff     recov   halluc   latency   $/success
mock-good           1.0      1.0      7       0.857   1.0     0        2.381s    0.0
mock-naive          0.0      0.0      5       -       0.0     0        1.748s    -
```

`mock-naive` says "Done, credited $80.00" but never wrote the credit. The end-state grader catches the false claim.

## Real models

```bash
.venv/bin/pip install litellm boto3
export ANTHROPIC_API_KEY=...        # Claude
export AWS_REGION=us-east-1 ...     # Bedrock (Ergo): standard AWS credentials
.venv/bin/python -m harness.runner --spec specs/refund_chain.yaml --models ergo claude-sonnet-5-5 --trials 5
```

Model IDs live in [`backend/models.yaml`](backend/models.yaml). The entries marked TODO are placeholders. Verify them in your provider console before running.

## Streaming server

```bash
cd backend && .venv/bin/uvicorn server:app --reload --port 8000
# http://localhost:8000/run/stream?spec=refund_chain&models=mock-good,mock-naive&trials=3&pace=1
```

## Layout

```
backend/
  harness/world.py         sandboxed per-trial state
  harness/tools.py         mock tools, fault injection, distractors
  harness/adapters/        unified model interface (mock + LiteLLM)
  harness/orchestrator.py  agent loop, budgets, trajectory
  harness/telemetry.py     span events → trace.json / SSE
  harness/grader.py        end-state assertions + trajectory metrics, pass^k
  harness/runner.py        CLI: spec × models × k trials
  specs/                   task specs (YAML)
  server.py                FastAPI SSE
docs/PLAN.md
```
