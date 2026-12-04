# CLAUDE.md

Guidance for Claude Code (and humans) working in this repo. Read it before starting a task.

## What this is

A benchmark for **LLM tool calling and multi-agent orchestration**. It compares Amazon Ergo, Claude, GPT and open-weight models on the same tasks. Each run happens in a sandboxed world (per-trial in-memory SQLite) and is graded on the **final world state**, not on matching an exact tool-call sequence.

- Architecture, archetypes, metrics, timeline: `docs/PLAN.md`
- Adding a task: `docs/ADDING_A_TASK.md`
- trace.json / SSE event contract (the dashboard depends on it): `docs/TRACE_FORMAT.md`

## Layout

```
backend/harness/
  world.py            per-trial sandbox (SQLite), reset/snapshot
  tools/base.py       Tool, ToolRegistry, validation, fault injection, subset views
  tools/<toolset>.py  one module per domain: TOOLSET, SCHEMA, TOOLS (auto-discovered)
  adapters/           ModelAdapter interface, MockAdapter, LiteLLMAdapter, get_adapter()
  adapters/policies/  scripted offline mock per task: POLICIES = {spec_id: fn} (auto-discovered)
  orchestrator.py     agent loop, budgets, Step/Trajectory, runtime handlers
  multi_agent.py      delegate handler for orchestrator → worker handoffs
  grader.py           assertion kinds, trajectory + handoff metrics, pass^k
  telemetry.py        span events → trace.json / SSE
  runner.py           CLI: specs × models × k trials → report.json + trace.json
backend/specs/        one YAML per task
backend/tests/        unittest suite (stdlib only)
backend/server.py     FastAPI SSE server
backend/models.yaml   model alias → LiteLLM model id (+ pricing)
frontend/             Next.js dashboard (static export)
```

## Commands

```bash
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt   # first time
.venv/bin/python -m unittest discover -s tests -v                    # must pass before any PR
.venv/bin/python -m harness.runner --suite specs --models mock-good mock-naive --trials 3
.venv/bin/python -m harness.runner --spec specs/<task>.yaml --models mock-good mock-naive --trials 3
.venv/bin/uvicorn server:app --reload --port 8000                    # SSE server
```

Frontend: `cd frontend && npm ci && npm run dev`. CI also runs `npx tsc --noEmit` and `npm run build`.

## Rules

1. **Work on a branch and open a PR. Never push to `main`.** CI must be green before merge.
2. **Prefer adding files to editing framework files.** Toolsets, specs and mock policies are plug-ins. A new task should only *add* files. Changes to framework files (`world.py`, `tools/base.py`, `orchestrator.py`, `multi_agent.py`, `grader.py`, `runner.py`, `adapters/*.py` except `policies/`) go in their own small PR that explains why. Keep them backward compatible.
3. **Every task must discriminate.** The `good` mock passes every assertion and the `naive` mock fails at least one, by making the mistake its archetype targets. `tests/test_harness.py` enforces this for every spec. Never weaken that test to make a task pass.
4. **Tasks must be fair to real models.** Prompts, tool descriptions and error messages must be unambiguous to a real LLM. Don't tune them to the mock. The mock only proves the grader can tell good from bad.
5. **Grade the end state.** Prefer `db_row_*` assertions. Use `tool_*` and `final_text_*` only when the correct outcome *is* an action or a reply (e.g. asking a clarifying question). Give every assertion a `label:`.
6. **Tools are deterministic** and touch only the `World`. Raise `ToolError(status, message)` with realistic HTTP-like statuses and messages that say how to fix the call.
7. **Same treatment for every model.** No per-model prompts or tool schemas. Model-specific settings live only in `models.yaml`.
8. **No secrets in the repo.** API keys come from environment variables (`.env` is gitignored). Verify model IDs against the provider console before relying on them.
9. **Don't break the trace contract.** If you add fields to trace.json or SSE events, update `docs/TRACE_FORMAT.md` in the same PR. Never rename or remove fields the dashboard uses.
10. Commit messages: imperative summary line, then a short body saying what changed and why.

## Definition of done for a PR

- `python -m unittest discover -s tests` passes
- `python -m harness.runner --suite specs --models mock-good mock-naive --trials 3` shows mock-good 1.0 / mock-naive 0.0 on every task
- Docs updated if behaviour or a contract changed
- PR description includes the runner's output table for any new or changed task
