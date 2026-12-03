"""Layer 5 (telemetry half): OpenTelemetry-style span collector.

Every event is appended to one chronological list. Two consumers use it:
  * trace.json: the dashboard replays it, and its time-travel scrubber is
    just events[:cursor].
  * an optional live callback: the FastAPI server forwards each event over SSE.

Event types: span_start, span_end, tool_error, message.
"""

from __future__ import annotations

import itertools
import time
from typing import Any, Callable

EventSink = Callable[[dict[str, Any]], None]


class Telemetry:
    def __init__(self, run_id: str, sink: EventSink | None = None):
        self.run_id = run_id
        self.events: list[dict[str, Any]] = []
        self._sink = sink
        self._ids = itertools.count(1)
        self._seq = itertools.count(0)
        self._t0 = time.perf_counter()
        # Simulated runs (MockAdapter) advance a virtual clock so timelines stay meaningful.
        self._offset = 0.0
        self._open: dict[str, dict[str, Any]] = {}

    def now(self) -> float:
        return round(time.perf_counter() - self._t0 + self._offset, 4)

    def advance(self, seconds: float) -> None:
        self._offset += seconds

    def _emit(self, type_: str, **fields: Any) -> dict[str, Any]:
        ev = {"seq": next(self._seq), "run_id": self.run_id, "t": self.now(), "type": type_, **fields}
        self.events.append(ev)
        if self._sink:
            self._sink(ev)
        return ev

    def start(self, kind: str, name: str, parent: str | None = None, **attrs: Any) -> str:
        span_id = f"s{next(self._ids)}"
        self._open[span_id] = {"start": self.now()}
        self._emit("span_start", span_id=span_id, parent_id=parent, kind=kind, name=name, attrs=attrs)
        return span_id

    def end(self, span_id: str, status: str = "ok", **attrs: Any) -> None:
        start = self._open.pop(span_id, {}).get("start", self.now())
        self._emit("span_end", span_id=span_id, status=status,
                   duration_s=round(self.now() - start, 4), attrs=attrs)

    def tool_error(self, span_id: str, status: int, payload: dict[str, Any], injected: bool) -> None:
        self._emit("tool_error", span_id=span_id, status=status, injected=injected, payload=payload)

    def message(self, span_id: str, role: str, content: str | None) -> None:
        self._emit("message", span_id=span_id, role=role, content=content)
