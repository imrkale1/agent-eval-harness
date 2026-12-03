"""Layer 4 (state half): the sandboxed world.

Each trial gets a fresh, isolated in-memory SQLite database. The schema comes
from the task's toolset and the rows from the spec's seed. Nothing persists
between trials, so pass^k runs never leak state.
"""

from __future__ import annotations

import sqlite3
from typing import Any


class World:
    """An isolated, resettable sandbox state for one trial."""

    def __init__(self, schema: dict[str, str], seed: dict[str, list[dict[str, Any]]] | None = None):
        self.schema = schema
        self._seed = seed or {}
        unknown = set(self._seed) - set(schema)
        if unknown:
            raise ValueError(f"seed has tables not in the toolset schema: {sorted(unknown)}")
        self.db: sqlite3.Connection = self._build()

    def _build(self) -> sqlite3.Connection:
        # check_same_thread=False: the API server runs trials in a worker thread.
        db = sqlite3.connect(":memory:", check_same_thread=False)
        db.row_factory = sqlite3.Row
        for table, cols in self.schema.items():
            db.execute(f"CREATE TABLE {table} ({cols})")
        for table, rows in self._seed.items():
            for row in rows:
                keys = ", ".join(row)
                marks = ", ".join("?" for _ in row)
                db.execute(f"INSERT INTO {table} ({keys}) VALUES ({marks})", list(row.values()))
        db.commit()
        return db

    def reset(self) -> None:
        """Discard all state and rebuild from the seed. Called before each trial."""
        self.db.close()
        self.db = self._build()

    def query(self, sql: str, params: tuple = ()) -> list[dict[str, Any]]:
        return [dict(r) for r in self.db.execute(sql, params).fetchall()]

    def execute(self, sql: str, params: tuple = ()) -> int:
        cur = self.db.execute(sql, params)
        self.db.commit()
        return cur.lastrowid or 0

    def snapshot(self) -> dict[str, list[dict[str, Any]]]:
        """Full dump of every table: used for the before/after state-diff view."""
        return {t: self.query(f"SELECT * FROM {t}") for t in self.schema}
