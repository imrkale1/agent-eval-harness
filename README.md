# Agent Eval Harness

Benchmark **tool calling and multi-agent orchestration** across LLMs: Amazon Ergo, Claude, GPT, and open-weight models. Each run is graded on the **final state of a sandboxed world**, not on matching an exact tool-call script.

See **[docs/PLAN.md](docs/PLAN.md)** for the architecture, test archetypes, metrics, and timeline.

## Status

All six archetypes are implemented: **7 tasks**, each verified to separate a good agent from a naive one (see `backend/specs/`). Real-model runs, the dashboard, BFCL and SWE-bench are next, tracked in [GitHub Issues](../../issues). Contributors (and their Claude Code) should read [CLAUDE.md](CLAUDE.md) first.

The pipeline:

- task spec → per-trial sandbox (in-memory SQLite) → model adapter → agent loop → mock tools with fault injection → end-state grader → `report.json` + `trace.json`
- FastAPI server that streams span events over SSE
- an offline `MockAdapter` (profiles `good` / `naive`), so you can run everything without API keys
- `LiteLLMAdapter` for real models (Bedrock, Anthropic, OpenAI, OpenRouter, vLLM)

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
