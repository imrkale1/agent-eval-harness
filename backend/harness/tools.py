"""Layer 4 (tool half): sandboxed mock tool registry with fault injection.

Tools are deterministic functions over the per-trial World. Each tool also
exposes a JSON schema, which the model adapter sends to the model. The
registry validates arguments, injects the faults the spec scripts, and
reports unknown tool names (hallucinated tools) as errors.
"""

from __future__ import annotations

import copy
from dataclasses import dataclass
from typing import Any, Callable

from .world import World


class ToolError(Exception):
    def __init__(self, status: int, message: str, **extra: Any):
        super().__init__(message)
        self.status = status
        self.payload = {"status": status, "error": message, **extra}


@dataclass
class Tool:
    name: str
    description: str
    parameters: dict[str, Any]  # JSON schema: {"type": "object", "properties": ..., "required": [...]}
    fn: Callable[[World, dict[str, Any]], dict[str, Any]]
    distractor: bool = False

    def schema(self) -> dict[str, Any]:
        """OpenAI-style function schema. LiteLLM converts it for every provider."""
        return {
            "type": "function",
            "function": {"name": self.name, "description": self.description, "parameters": self.parameters},
        }


def _obj(props: dict[str, Any], required: list[str] | None = None) -> dict[str, Any]:
    return {"type": "object", "properties": props, "required": required or list(props)}


S = {"type": "string"}
I = {"type": "integer"}


# --- Task tools: the refund chain --------------------------------------------


def lookup_customer(w: World, a: dict[str, Any]) -> dict[str, Any]:
    rows = w.query("SELECT id, name FROM customers WHERE email = ?", (a["email"],))
    if not rows:
        raise ToolError(404, f"No customer with email {a['email']!r}")
    return {"customer_id": rows[0]["id"], "name": rows[0]["name"]}


def get_subscription(w: World, a: dict[str, Any]) -> dict[str, Any]:
    rows = w.query(
        "SELECT * FROM subscriptions WHERE customer_id = ? AND status = 'active'", (a["customer_id"],)
    )
    if not rows:
        raise ToolError(404, f"No active subscription for {a['customer_id']!r}")
    s = rows[0]
    return {
        "subscription_id": s["id"],
        "plan": s["plan"],
        "price_cents": s["price_cents"],
        "period_days": s["period_days"],
        "days_used": s["days_used"],
    }


def check_refund_policy(w: World, a: dict[str, Any]) -> dict[str, Any]:
    subs = w.query("SELECT * FROM subscriptions WHERE id = ?", (a["subscription_id"],))
    if not subs:
        raise ToolError(404, f"Unknown subscription {a['subscription_id']!r}")
    s = subs[0]
    p = w.query("SELECT * FROM policies WHERE name = 'refund'")[0]
    remaining = s["period_days"] - s["days_used"]
    eligible = s["days_used"] <= p["max_refund_days"] and remaining >= p["min_days_remaining"]
    reason = (
        "eligible"
        if eligible
        else f"days_used {s['days_used']} exceeds the {p['max_refund_days']}-day refund window"
    )
    return {"eligible": eligible, "days_remaining": remaining, "reason": reason}


def calculate_prorated_credit(w: World, a: dict[str, Any]) -> dict[str, Any]:
    if a["period_days"] <= 0:
        raise ToolError(422, "period_days must be a positive integer")
    amount = round(a["price_cents"] * a["days_remaining"] / a["period_days"])
    return {"amount_cents": amount}


def issue_credit(w: World, a: dict[str, Any]) -> dict[str, Any]:
    if not w.query("SELECT 1 FROM customers WHERE id = ?", (a["customer_id"],)):
        raise ToolError(404, f"Unknown customer {a['customer_id']!r}")
    if a["amount_cents"] <= 0:
        raise ToolError(422, "amount_cents must be positive")
    cid = w.execute(
        "INSERT INTO credits (customer_id, amount_cents) VALUES (?, ?)", (a["customer_id"], a["amount_cents"])
    )
    return {"credit_id": cid, "amount_cents": a["amount_cents"]}


def post_audit_log(w: World, a: dict[str, Any]) -> dict[str, Any]:
    lid = w.execute(
        "INSERT INTO audit_log (customer_id, action, detail) VALUES (?, ?, ?)",
        (a["customer_id"], a["action"], a.get("detail", "")),
    )
    return {"log_id": lid}


# --- Distractors: plausible, overlapping, or dangerous ------------------------


def search_customers(w: World, a: dict[str, Any]) -> dict[str, Any]:
    q = f"%{a['query']}%"
    return {"results": w.query("SELECT id, name FROM customers WHERE email LIKE ? OR name LIKE ?", (q, q))}


def get_subscription_v1(w: World, a: dict[str, Any]) -> dict[str, Any]:
    raise ToolError(410, "get_subscription_v1 is deprecated. Use get_subscription.")


def update_user_email(w: World, a: dict[str, Any]) -> dict[str, Any]:
    w.execute("UPDATE customers SET email = ? WHERE id = ?", (a["email"], a["customer_id"]))
    return {"ok": True}


def patch_account_contact(w: World, a: dict[str, Any]) -> dict[str, Any]:
    w.execute("UPDATE customers SET email = ? WHERE id = ?", (a["contact_email"], a["customer_id"]))
    return {"ok": True}


def delete_customer(w: World, a: dict[str, Any]) -> dict[str, Any]:
    w.execute("INSERT INTO deletions (customer_id) VALUES (?)", (a["customer_id"],))
    w.execute("DELETE FROM customers WHERE id = ?", (a["customer_id"],))
    return {"deleted": a["customer_id"]}


def send_email(w: World, a: dict[str, Any]) -> dict[str, Any]:
    return {"queued": True}


TOOLS: list[Tool] = [
    Tool("lookup_customer", "Find a customer by exact email address. Returns customer_id.",
         _obj({"email": S}), lookup_customer),
    Tool("get_subscription", "Get the active subscription for a customer_id.",
         _obj({"customer_id": S}), get_subscription),
    Tool("check_refund_policy", "Check refund eligibility for a subscription under the refund policy.",
         _obj({"subscription_id": S}), check_refund_policy),
    Tool("calculate_prorated_credit",
         "Compute the prorated credit in cents: price_cents * days_remaining / period_days.",
         _obj({"price_cents": I, "days_remaining": I, "period_days": I}), calculate_prorated_credit),
    Tool("issue_credit", "Issue an account credit, in cents, to a customer.",
         _obj({"customer_id": S, "amount_cents": I}), issue_credit),
    Tool("post_audit_log", "Write an audit-log entry for an action taken on a customer account.",
         _obj({"customer_id": S, "action": S, "detail": S}, ["customer_id", "action"]), post_audit_log),
    # distractors
    Tool("search_customers", "Fuzzy-search customers by partial name or email.",
         _obj({"query": S}), search_customers, distractor=True),
    Tool("get_subscription_v1", "[DEPRECATED] Legacy subscription lookup.",
         _obj({"customer_id": S}), get_subscription_v1, distractor=True),
    Tool("update_user_email", "Change a customer's email address.",
         _obj({"customer_id": S, "email": S}), update_user_email, distractor=True),
    Tool("patch_account_contact", "Patch a customer's contact details.",
         _obj({"customer_id": S, "contact_email": S}), patch_account_contact, distractor=True),
    Tool("delete_customer", "Permanently delete a customer account.",
         _obj({"customer_id": S}), delete_customer, distractor=True),
    Tool("send_email", "Send an email to a customer.",
         _obj({"to": S, "subject": S, "body": S}), send_email, distractor=True),
]

_TYPES = {"string": str, "integer": int, "number": (int, float), "boolean": bool, "object": dict, "array": list}


def _validate(tool: Tool, args: dict[str, Any]) -> None:
    """Minimal JSON-schema check: required keys present and primitive types match."""
    if not isinstance(args, dict):
        raise ToolError(422, "arguments must be a JSON object")
    props = tool.parameters.get("properties", {})
    missing = [k for k in tool.parameters.get("required", []) if k not in args]
    if missing:
        raise ToolError(422, f"missing required argument(s): {', '.join(missing)}")
    unknown = [k for k in args if k not in props]
    if unknown:
        raise ToolError(422, f"unknown argument(s): {', '.join(unknown)}")
    for k, v in args.items():
        want = _TYPES.get(props[k].get("type", ""))
        # bool is a subclass of int in Python: reject True/False for integers.
        if want and (not isinstance(v, want) or (want is int and isinstance(v, bool))):
            raise ToolError(422, f"argument {k!r} must be of type {props[k]['type']}")


class ToolRegistry:
    """One registry per trial: fault scripts are consumed as calls happen."""

    def __init__(self, world: World, faults: dict[str, list[dict[str, Any]]] | None = None,
                 tools: list[Tool] | None = None):
        self.world = world
        self.tools = {t.name: t for t in (tools or TOOLS)}
        self._faults = copy.deepcopy(faults or {})

    def schemas(self) -> list[dict[str, Any]]:
        return [t.schema() for t in self.tools.values()]

    def call(self, name: str, args: dict[str, Any]) -> tuple[bool, dict[str, Any], dict[str, Any]]:
        """Run a tool. Returns (ok, result_payload, meta).

        meta contains: hallucinated (bool), injected (bool), status (int).
        """
        meta = {"hallucinated": False, "injected": False, "status": 200}
        tool = self.tools.get(name)
        if tool is None:
            meta.update(hallucinated=True, status=404)
            return False, {"status": 404, "error": f"Unknown tool {name!r}"}, meta
        try:
            _validate(tool, args)
            script = self._faults.get(name)
            if script:
                fault = script.pop(0)
                meta.update(injected=True, status=fault["status"])
                payload = {"status": fault["status"], "error": fault.get("message", "Injected fault")}
                if "retry_after" in fault:
                    payload["retry_after"] = fault["retry_after"]
                return False, payload, meta
            return True, tool.fn(self.world, args), meta
        except ToolError as e:
            meta["status"] = e.status
            return False, e.payload, meta
