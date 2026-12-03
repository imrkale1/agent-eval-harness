"""FastAPI server: streams benchmark runs to the dashboard over SSE.

    uvicorn server:app --reload --port 8000

GET /models                     model aliases
GET /specs                      available task specs
GET /run/stream?spec=refund_chain&models=mock-good,mock-naive&trials=3&pace=1
                                (spec=all runs every spec in specs/)
                                SSE: span_start | span_end | tool_error | message,
                                then a final `report` event with the leaderboard
GET /runs                       stored runs
GET /runs/{run_id}/trace        full trace.json for replay
"""

from __future__ import annotations

import asyncio
import json
import threading
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from sse_starlette.sse import EventSourceResponse

from harness.adapters import list_models
from harness.runner import run, write_outputs

ROOT = Path(__file__).resolve().parent
SPECS = ROOT / "specs"
RUNS = ROOT / "out" / "runs"

app = FastAPI(title="Agent Eval Harness")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_methods=["GET"],
    allow_headers=["*"],
)


def _spec_path(name: str) -> Path:
    # Only names of files that exist in specs/ are accepted (no path traversal).
    available = {p.stem: p for p in SPECS.glob("*.yaml")}
    if name not in available:
        raise HTTPException(404, f"Unknown spec {name!r}. Available: {sorted(available)}")
    return available[name]


@app.get("/models")
def models() -> list[str]:
    return list_models()


@app.get("/specs")
def specs() -> list[str]:
    return sorted(p.stem for p in SPECS.glob("*.yaml"))


@app.get("/runs")
def runs() -> list[str]:
    return sorted((p.name for p in RUNS.iterdir() if p.is_dir()), reverse=True) if RUNS.exists() else []


@app.get("/runs/{run_id}/trace")
def trace(run_id: str) -> FileResponse:
    if run_id not in runs():
        raise HTTPException(404, "Unknown run")
    return FileResponse(RUNS / run_id / "trace.json", media_type="application/json")


@app.get("/run/stream")
async def run_stream(
    spec: str,
    models: str = Query("mock-good", description="comma-separated model aliases"),
    trials: int = Query(3, ge=1, le=20),
    pace: bool = Query(False, description="replay simulated timings in real time"),
) -> EventSourceResponse:
    spec_paths = [str(p) for p in sorted(SPECS.glob("*.yaml"))] if spec == "all" else [str(_spec_path(spec))]
    model_list = [m.strip() for m in models.split(",") if m.strip()]
    known = set(list_models())
    if bad := [m for m in model_list if m not in known]:
        raise HTTPException(400, f"Unknown model(s): {bad}")

    loop = asyncio.get_running_loop()
    queue: asyncio.Queue[tuple[str, Any]] = asyncio.Queue()

    def sink(ev: dict[str, Any]) -> None:
        loop.call_soon_threadsafe(queue.put_nowait, ("span", ev))

    def worker() -> None:
        try:
            result = run(spec_paths, model_list, trials, sink)
            write_outputs(result, RUNS / result["id"])
            loop.call_soon_threadsafe(queue.put_nowait, ("report", {
                "id": result["id"], "summary": result["summary"], "leaderboard": result["leaderboard"],
            }))
        except Exception as e:
            loop.call_soon_threadsafe(queue.put_nowait, ("error", {"error": f"{type(e).__name__}: {e}"}))
        finally:
            loop.call_soon_threadsafe(queue.put_nowait, ("done", None))

    threading.Thread(target=worker, daemon=True).start()

    async def events():
        last_t: dict[str, float] = {}
        while True:
            kind, data = await queue.get()
            if kind == "done":
                break
            if kind == "span" and pace:
                prev = last_t.get(data["run_id"], 0.0)
                await asyncio.sleep(min(1.0, max(0.0, data["t"] - prev)))
                last_t[data["run_id"]] = data["t"]
            yield {"event": data["type"] if kind == "span" else kind, "data": json.dumps(data, default=str)}

    return EventSourceResponse(events())
