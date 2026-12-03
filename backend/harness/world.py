"""Layer 4 (state half): the sandboxed world.

Each trial gets a fresh, isolated in-memory SQLite database seeded from the
task spec. Nothing persists between trials, so pass^k runs never leak state.
"""

from __future__ import annotations

import sqlite3
from typing import Any

# Schema for every table a tool may read or write. Tables the seed does not
# populate still exist (empty), so tools and assertions can rely on them.
SCHEMA = {
    "customers": "id TEXT PRIMARY KEY, email TEXT, name TEXT",
    "subscriptions": (
        "id TEXT PRIMARY KEY, customer_id TEXT, plan TEXT, price_cents INTEGER, "
        "period_days INTEGER, days_used INTEGER, status TEXT"
    ),
    "policies": "name TEXT PRIMARY KEY, max_refund_days INTEGER, min_days_remaining INTEGER",
    "credits": "id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id TEXT, amount_cents INTEGER",
    "audit_log": "id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id TEXT, action TEXT, detail TEXT",
    "deletions": "id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id TEXT",
}


class World:
    """An isolated, resettable sandbox state for one trial."""

    def __init__(self, seed: dict[str, list[dict[str, Any]]]):
        self._seed = seed
        self.db: sqlite3.Connection = self._build()

    def _build(self) -> sqlite3.Connection:
        db = sqlite3.connect(":memory:")
        db.row_factory = sqlite3.Row
        for table, cols in SCHEMA.items():
            db.execute(f"CREATE TABLE {table} ({cols})")
        for table, rows in (self._seed or {}).items():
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
        return {t: self.query(f"SELECT * FROM {t}") for t in SCHEMA}
