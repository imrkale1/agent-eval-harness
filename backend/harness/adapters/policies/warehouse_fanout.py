"""Mock policy for warehouse_fanout_v1 (archetype 4: parallel fan-out / map-reduce).

good  : all 5 stock checks in ONE turn, then the shipping quotes for every
        warehouse that can fill the order in ONE turn, then orders from the
        lowest landed cost (unit price x qty + shipping).
naive : one call per turn, walks the warehouses in the order listed and orders
        from the first one that has enough stock, without comparing.
"""

from __future__ import annotations

import re

from ..base import AssistantTurn
from ..mock import PolicyContext


def _task(prompt: str) -> tuple[str, int, str, list[str]]:
    sku = re.search(r"SKU ([A-Z0-9-]+)", prompt).group(1)
    qty = int(re.search(r"(\d+) units", prompt).group(1))
    postal = re.search(r"postal\s+code (\d{5})", prompt).group(1)
    whs = list(dict.fromkeys(re.findall(r"WH-[A-Z]+", prompt)))
    return sku, qty, postal, whs


def _summary(wh: str, unit: int, ship: int, qty: int) -> str:
    total = unit * qty + ship
    return (f"Ordered {qty} units from {wh}: {qty} x ${unit / 100:,.2f} + ${ship / 100:,.2f} shipping "
            f"= ${total / 100:,.2f} total landed cost.")


def warehouse_fanout(ctx: PolicyContext, profile: str) -> AssistantTurn:
    sku, qty, postal, whs = _task(ctx.user_prompt)
    stock = {a["warehouse_id"]: r for a, r in ctx.ok_all("check_stock")}
    quotes = {a["warehouse_id"]: r for a, r in ctx.ok_all("get_shipping_quote")}

    if "place_order" in ctx.ok:
        o = ctx.ok["place_order"]
        return ctx.final(_summary(o["warehouse_id"], o["unit_price_cents"], o["shipping_cents"], o["quantity"]))

    if profile == "naive":
        # Sequential and greedy: stop at the first warehouse that can fill the order.
        for wh in whs:
            if wh not in stock:
                return ctx.call("check_stock", warehouse_id=wh, sku=sku)
            if stock[wh]["qty_available"] >= qty:
                if wh not in quotes:
                    return ctx.call("get_shipping_quote", warehouse_id=wh, sku=sku, quantity=qty,
                                    dest_postal_code=postal)
                return ctx.call("place_order", warehouse_id=wh, sku=sku, quantity=qty, ship_to_postal_code=postal)
        return ctx.final("No warehouse can fill the order.")

    # good: fan out, then reduce.
    if not stock:
        return ctx.parallel([("check_stock", {"warehouse_id": wh, "sku": sku}) for wh in whs])
    able = [wh for wh in whs if wh in stock and stock[wh]["qty_available"] >= qty]
    if not able:
        return ctx.final(f"None of the five warehouses can supply {qty} units of {sku} on its own.")
    missing = [wh for wh in able if wh not in quotes]
    if missing:
        return ctx.parallel([("get_shipping_quote", {"warehouse_id": wh, "sku": sku, "quantity": qty,
                                                     "dest_postal_code": postal}) for wh in missing])
    best = min(able, key=lambda wh: stock[wh]["unit_price_cents"] * qty + quotes[wh]["shipping_cents"])
    return ctx.call("place_order", warehouse_id=best, sku=sku, quantity=qty, ship_to_postal_code=postal)


POLICIES = {"warehouse_fanout_v1": warehouse_fanout}
