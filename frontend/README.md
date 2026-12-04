# Agent Eval Harness: dashboard

A Next.js dashboard that replays and live-streams benchmark runs. It reads the `trace.json` contract in [`../docs/TRACE_FORMAT.md`](../docs/TRACE_FORMAT.md).

A left sidebar switches between four views:

**Overview** (`/`): headline result, one card per model (pass^k, pass@1, a pass/fail bar per task, latency and cost per success), a per-archetype bar chart, and a task checklist that opens any result in Replay.

**Replay** (`/replay`)
- task / model / trial selector with pass/fail marks
- agent & tool graph (React Flow): orchestrator → worker handoffs, parallel fan-out, injected faults vs model errors
- time-travel scrubber: play, step, or scrub through every event
- event stream: messages, tool arguments and results, status pills
- tabs for the grader (assertions, trajectory metrics, handoff fidelity, blame), the span timeline, and the world-state diff

**Leaderboard** (`/leaderboard`): best-model cards, per-model summary, pass^k vs latency/cost scatter, archetype × model heatmap, per-task table.

**Live run**: the Replay view fed by the backend's SSE stream (see below).

When the trace comes from the offline mock models, the status line at the bottom says the data is **simulated**, because their latency, token and cost figures are synthetic.

## Run locally

```bash
npm ci
npm run dev          # http://localhost:3000, replays public/trace.json
```

Other ways to load data:
- **Open trace** (button at the top right): load any `trace.json` from disk.
- `?trace=/path.json`: load a different same-origin file from `public/`.

### Generate a new trace

```bash
cd ../backend
.venv/bin/python -m harness.runner --suite specs --models mock-good mock-naive --trials 3 --out out
cp out/trace.json ../frontend/public/trace.json
```

Swap in real models (`--models ergo claude-sonnet-5-5 ...`) once API keys are set. See the root README.

## Live mode

Start the backend's SSE server, then pick **Live run** in the sidebar:

```bash
cd ../backend && .venv/bin/uvicorn server:app --port 8000
```

Pick a task (or "all"), models, trials and pacing. Events stream in as the run happens. When it finishes, the dashboard loads the stored trace for full replay.

The API URL defaults to `http://localhost:8000`. Override it with `NEXT_PUBLIC_API_URL`. The server allows CORS from `localhost:3000`.

## Build and deploy

```bash
npm run typecheck
npm run build        # static export to out/ (output: 'export'); no server needed
npx serve out        # preview the export
```

`out/` is a fully static site that replays `public/trace.json`, so it can be hosted on Vercel, GitHub Pages, S3 and the like. On Vercel, set the project root to `frontend/`. To serve under a sub-path (e.g. GitHub Pages), set `NEXT_PUBLIC_BASE_PATH=/repo-name` at build time. Live mode needs a reachable backend, so a static deploy is replay-only.

## Structure

```
app/                 routes: / (overview), /replay, /leaderboard
components/
  overview/          status banner, model cards, archetype chart, task checklist
  picker/            task / model / trial selector
  graph/             React Flow agent & tool graph (dagre layout)
  scrubber/          time-travel controls
  timeline/          span Gantt
  stream/            event stream
  grader/            assertions, metrics, blame
  diff/              world-state diff
  leaderboard/       tables, scatter plots, heatmap
  live/              live-run form
lib/
  trace.ts           trace types, validation, span-tree builder
  store.ts           Zustand store (events + cursor drive every view)
  graph.ts           span tree → graph layout
  live.ts            SSE client
  loadTrace.ts       static trace loading
```
