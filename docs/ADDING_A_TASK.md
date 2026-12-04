# Adding a benchmark task

A task needs three files. Each kind is discovered automatically, so no registry needs editing.

| File | Purpose |
|---|---|
| `backend/harness/tools/<toolset>.py` | `TOOLSET`, `SCHEMA` (SQLite tables), `TOOLS` (task tools + distractors) |
| `backend/specs/<task>.yaml` | prompt, seed rows, faults, budgets, assertions |
| `backend/harness/adapters/policies/<task>.py` | `POLICIES = {"<spec id>": fn}`: scripted offline mock with a `good` and a `naive` profile |

Several specs can share one toolset.

## 1. Toolset

```python
from ..world import World
from .base import I, S, Tool, ToolError, obj

TOOLSET = "warehouse"
SCHEMA = {"stock": "sku TEXT, region TEXT, qty INTEGER", "orders": "id INTEGER PRIMARY KEY AUTOINCREMENT, sku TEXT, region TEXT"}

def check_stock(w: World, a):
    rows = w.query("SELECT qty FROM stock WHERE sku = ? AND region = ?", (a["sku"], a["region"]))
    if not rows:
        raise ToolError(404, "unknown sku/region")       # becomes {"status": 404, "error": ...}
    return {"qty": rows[0]["qty"]}

TOOLS = [
    Tool("check_stock", "Units of a SKU in one region.", obj({"sku": S, "region": S}), check_stock),
    Tool("check_stock_v1", "[DEPRECATED] ...", obj({"sku": S}), ..., distractor=True),
]
```

- Tools must be deterministic and touch only the `World`.
- Raise `ToolError(status, message, **extra)` for realistic errors: 404, 409, 410 (deprecated), 422 (validation).
- Mark distractors with `distractor=True`. The grader counts calls to them.
- The registry already validates arguments (required, unknown, type, `enum`) and returns a 422 before the tool runs.

## 2. Spec

```yaml
id: warehouse_fanout_v1
archetype: parallel_fanout      # one of the six archetypes
toolset: warehouse
title: "..."
prompt: "..."
context: |                       # optional: appended to the system prompt (e.g. a policy doc)
  ...
world:
  seed: { stock: [ {sku: A1, region: east, qty: 4} ] }
faults:                          # optional, consumed in order, one per matching call
  check_stock:
    - { status: 429, message: "Rate limited", retry_after: 1 }
    - { status: 404, message: "No results", when: { region: "west" } }   # only when args match
budgets: { max_turns: 12, max_tool_calls: 20 }
assertions:                      # graded on the FINAL state; see grader.py for every kind
  - { kind: db_row_exists, table: orders, where: {sku: A1}, expect: {region: east}, label: "ordered from cheapest region" }
  - { kind: tool_not_called, tool: check_stock_v1 }
  - { kind: final_text_matches, pattern: "east" }
trajectory:
  optimal_tool_calls: 6
```

Assertion kinds: `db_row_exists`, `db_row_absent`, `db_row_count`, `tool_called`, `tool_not_called`, `tool_not_attempted`, `final_text_matches`, `final_text_not_matches`.

Prefer world-state assertions. Use text assertions only when the correct outcome *is* a reply, for example asking a clarifying question.

## 3. Mock policy

```python
from ..base import AssistantTurn
from ..mock import PolicyContext

def warehouse_fanout(ctx: PolicyContext, profile: str) -> AssistantTurn:
    if "check_stock" not in ctx.ok:
        if profile == "good":    # all regions in one turn
            return ctx.parallel([("check_stock", {"sku": "A1", "region": r}) for r in REGIONS])
        ...                      # naive: one region per turn, or stops early
    return ctx.final("...")

POLICIES = {"warehouse_fanout_v1": warehouse_fanout}
```

`PolicyContext` gives you `user_prompt`, `system`, `history` [(tool, args, result)], `ok` (latest success per tool), `ok_all(tool)`, `errors(tool)`, `last`, and reply builders `call()`, `parallel()`, `final()`.

**The `good` profile must pass every assertion, and the `naive` profile must fail at least one, by making the mistake the archetype is designed to catch.** This proves the task actually discriminates.

## Check

```bash
cd backend && .venv/bin/python -m harness.runner --spec specs/<task>.yaml --models mock-good mock-naive --trials 3
```
