"""Per-turn difficulty labels for expense_audit_v1, for routing (e.g. an OracleNode).

LABELS[spec_id][turn - 1] is "fast" (a cheap model suffices) or "strong" (needs judgment)
for the model turn with that 1-based index in the optimal trajectory.
"""

from __future__ import annotations

LABELS: dict[str, list[str]] = {
    "expense_audit_v1": [
        "fast",    # 1 get_report                 trivial lookup
        "fast",    # 2 get_employee               trivial lookup
        "fast",    # 3 get_expense_policy         trivial lookup (grade from step 2)
        "fast",    # 4 get_fx_rate                trivial lookup (currency + trip_end from step 1)
        "fast",    # 5 find_duplicate_receipts    trivial lookup
        "strong",  # 6 record_line_allowances     FX, per-meal caps, alcohol, duplicate: arithmetic across results
        "strong",  # 7 approve_report             limit applies to allowable (not claimed) total; exact amount
        "strong",  # 8 flag_duplicate_receipt     recall and apply the compliance rule from the policy text
        "fast",    # 9 final summary              formatting
    ],
}
