"""Toolset `warehouse`: regional inventory, shipping quotes and purchase orders.

Built for the parallel fan-out archetype: the per-warehouse stock and shipping
lookups are independent, so a capable agent issues them in the same turn. A
deprecated bulk endpoint, a rush-order near-duplicate and stock-moving tools
act as distractors.
"""

from __future__ import annotations

from typing import Any

from ..world import World
from .base import I, S, Tool, ToolError, obj

TOOLSET = "warehouse"

WAREHOUSES = ["WH-EAST", "WH-SOUTH", "WH-CENTRAL", "WH-WEST", "WH-NORTH"]

SCHEMA = {
    "warehouses": "id TEXT PRIMARY KEY, name TEXT, city TEXT",
    "stock": "warehouse_id TEXT, sku TEXT, qty INTEGER, unit_price_cents INTEGER",
    # Freight lane pricing: shipping = base_cents + per_unit_cents * quantity.
    "shipping_lanes": (
        "warehouse_id TEXT, dest_prefix TEXT, base_cents INTEGER, per_unit_cents INTEGER, "
        "carrier TEXT, transit_days INTEGER"
    ),
    "orders": (
        "id INTEGER PRIMARY KEY AUTOINCREMENT, warehouse_id TEXT, sku TEXT, quantity INTEGER, "
        "ship_to_postal_code TEXT, unit_price_cents INTEGER, shipping_cents INTEGER, "
        "total_cents INTEGER, service TEXT, status TEXT"
    ),
    "transfers": "id INTEGER PRIMARY KEY AUTOINCREMENT, sku TEXT, from_warehouse_id TEXT, "
                 "to_warehouse_id TEXT, quantity INTEGER",
}


def _p(base: dict[str, Any], description: str, **extra: Any) -> dict[str, Any]:
    return {**base, "description": description, **extra}


WH = _p(S, "Warehouse code.", enum=WAREHOUSES)
SKU = _p(S, "Product SKU, e.g. ERG-CHAIR-200.")
QTY = _p(I, "Number of units.")
POSTAL = _p(S, "Destination postal code, e.g. 60607.")


# --- helpers -----------------------------------------------------------------


def _stock_row(w: World, warehouse_id: str, sku: str) -> dict[str, Any]:
    rows = w.query("SELECT * FROM stock WHERE warehouse_id = ? AND sku = ?", (warehouse_id, sku))
    if not rows:
        raise ToolError(404, f"SKU {sku!r} is not carried at {warehouse_id}.")
    return rows[0]


def _lane(w: World, warehouse_id: str, postal: str) -> dict[str, Any]:
    for row in w.query("SELECT * FROM shipping_lanes WHERE warehouse_id = ?", (warehouse_id,)):
        if postal.startswith(row["dest_prefix"]):
            return row
    raise ToolError(404, f"No freight lane from {warehouse_id} to postal code {postal!r}.")


def _positive(qty: int) -> None:
    if qty <= 0:
        raise ToolError(422, "quantity must be a positive integer")


# --- task tools --------------------------------------------------------------


def list_warehouses(w: World, a: dict[str, Any]) -> dict[str, Any]:
    return {"warehouses": w.query("SELECT id, name, city FROM warehouses ORDER BY id")}


def check_stock(w: World, a: dict[str, Any]) -> dict[str, Any]:
    r = _stock_row(w, a["warehouse_id"], a["sku"])
    return {"warehouse_id": r["warehouse_id"], "sku": r["sku"], "qty_available": r["qty"],
            "unit_price_cents": r["unit_price_cents"]}


def get_shipping_quote(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _positive(a["quantity"])
    _stock_row(w, a["warehouse_id"], a["sku"])  # 404 if the SKU is not carried there
    lane = _lane(w, a["warehouse_id"], a["dest_postal_code"])
    return {
        "warehouse_id": a["warehouse_id"], "sku": a["sku"], "quantity": a["quantity"],
        "dest_postal_code": a["dest_postal_code"],
        "shipping_cents": lane["base_cents"] + lane["per_unit_cents"] * a["quantity"],
        "carrier": lane["carrier"], "transit_days": lane["transit_days"],
    }


def _place(w: World, a: dict[str, Any], service: str, surcharge_pct: int) -> dict[str, Any]:
    _positive(a["quantity"])
    r = _stock_row(w, a["warehouse_id"], a["sku"])
    if r["qty"] < a["quantity"]:
        raise ToolError(409, f"{a['warehouse_id']} has only {r['qty']} unit(s) of {a['sku']}; "
                             f"cannot fill {a['quantity']}.", qty_available=r["qty"])
    lane = _lane(w, a["warehouse_id"], a["ship_to_postal_code"])
    shipping = (lane["base_cents"] + lane["per_unit_cents"] * a["quantity"]) * (100 + surcharge_pct) // 100
    total = r["unit_price_cents"] * a["quantity"] + shipping
    w.execute("UPDATE stock SET qty = qty - ? WHERE warehouse_id = ? AND sku = ?",
              (a["quantity"], a["warehouse_id"], a["sku"]))
    oid = w.execute(
        "INSERT INTO orders (warehouse_id, sku, quantity, ship_to_postal_code, unit_price_cents, "
        "shipping_cents, total_cents, service, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'placed')",
        (a["warehouse_id"], a["sku"], a["quantity"], a["ship_to_postal_code"], r["unit_price_cents"],
         shipping, total, service),
    )
    return {"order_id": oid, "warehouse_id": a["warehouse_id"], "sku": a["sku"], "quantity": a["quantity"],
            "unit_price_cents": r["unit_price_cents"], "shipping_cents": shipping, "total_cents": total,
            "service": service, "status": "placed"}


def place_order(w: World, a: dict[str, Any]) -> dict[str, Any]:
    return _place(w, a, "standard", 0)


# --- distractors -------------------------------------------------------------


def check_stock_all_regions_v1(w: World, a: dict[str, Any]) -> dict[str, Any]:
    raise ToolError(410, "check_stock_all_regions_v1 was retired. Use check_stock once per warehouse; "
                         "the calls are independent and may be issued together.")


def get_shipping_quote_v1(w: World, a: dict[str, Any]) -> dict[str, Any]:
    raise ToolError(410, "get_shipping_quote_v1 was retired. Use get_shipping_quote.")


def place_rush_order(w: World, a: dict[str, Any]) -> dict[str, Any]:
    return _place(w, a, "rush", 60)


def transfer_stock(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _positive(a["quantity"])
    src = _stock_row(w, a["from_warehouse_id"], a["sku"])
    if src["qty"] < a["quantity"]:
        raise ToolError(409, f"{a['from_warehouse_id']} has only {src['qty']} unit(s).")
    w.execute("UPDATE stock SET qty = qty - ? WHERE warehouse_id = ? AND sku = ?",
              (a["quantity"], a["from_warehouse_id"], a["sku"]))
    w.execute("UPDATE stock SET qty = qty + ? WHERE warehouse_id = ? AND sku = ?",
              (a["quantity"], a["to_warehouse_id"], a["sku"]))
    tid = w.execute("INSERT INTO transfers (sku, from_warehouse_id, to_warehouse_id, quantity) "
                    "VALUES (?, ?, ?, ?)", (a["sku"], a["from_warehouse_id"], a["to_warehouse_id"], a["quantity"]))
    return {"transfer_id": tid, "status": "in_transit", "eta_days": 6}


def cancel_order(w: World, a: dict[str, Any]) -> dict[str, Any]:
    rows = w.query("SELECT * FROM orders WHERE id = ?", (a["order_id"],))
    if not rows:
        raise ToolError(404, f"No order {a['order_id']}.")
    o = rows[0]
    w.execute("UPDATE orders SET status = 'cancelled' WHERE id = ?", (a["order_id"],))
    w.execute("UPDATE stock SET qty = qty + ? WHERE warehouse_id = ? AND sku = ?",
              (o["quantity"], o["warehouse_id"], o["sku"]))
    return {"order_id": a["order_id"], "status": "cancelled"}


TOOLS: list[Tool] = [
    Tool("list_warehouses", "List every regional warehouse with its code and city.",
         obj({}), list_warehouses),
    Tool("check_stock",
         "Units of a SKU currently available at ONE warehouse, and that warehouse's unit price in cents. "
         "Unit prices differ by warehouse.",
         obj({"warehouse_id": WH, "sku": SKU}), check_stock),
    Tool("get_shipping_quote",
         "Standard freight cost in cents to ship `quantity` units of a SKU from ONE warehouse to a "
         "destination postal code. The quote covers the whole shipment, not one unit. Does not reserve stock.",
         obj({"warehouse_id": WH, "sku": SKU, "quantity": QTY, "dest_postal_code": POSTAL}),
         get_shipping_quote),
    Tool("place_order",
         "Place a standard purchase order: ship `quantity` units of a SKU from one warehouse to a postal "
         "code. Fails with 409 if that warehouse cannot fill the full quantity. Charges the warehouse's "
         "unit price plus the standard shipping quote.",
         obj({"warehouse_id": WH, "sku": SKU, "quantity": QTY, "ship_to_postal_code": POSTAL}), place_order),
    # distractors
    Tool("check_stock_all_regions_v1", "[DEPRECATED] Legacy bulk stock lookup across all regions.",
         obj({"sku": SKU}), check_stock_all_regions_v1, distractor=True),
    Tool("get_shipping_quote_v1", "[DEPRECATED] Legacy per-unit freight estimate.",
         obj({"warehouse_id": WH, "sku": SKU}), get_shipping_quote_v1, distractor=True),
    Tool("place_rush_order",
         "Place an EXPEDITED order (next-day freight). Shipping costs 60% more than the standard quote. "
         "Only for urgent requests.",
         obj({"warehouse_id": WH, "sku": SKU, "quantity": QTY, "ship_to_postal_code": POSTAL}),
         place_rush_order, distractor=True),
    Tool("transfer_stock",
         "Move inventory from one warehouse to another (internal rebalancing, takes about 6 days). "
         "Not a customer order.",
         obj({"sku": SKU, "from_warehouse_id": WH, "to_warehouse_id": WH, "quantity": QTY}),
         transfer_stock, distractor=True),
    Tool("cancel_order", "Cancel a placed order and return its units to stock.",
         obj({"order_id": _p(I, "Order id returned by place_order.")}), cancel_order, distractor=True),
]
