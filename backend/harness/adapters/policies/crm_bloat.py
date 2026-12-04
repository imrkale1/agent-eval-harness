"""Mock policy for crm_bloat_v1 (archetype 2: schema bloat & distractors).

good  : search_accounts -> create_contact -> set_billing_contact (3 calls).
naive : grabs the keyword match update_billing_contact_v1 (410, retired), ignores
        the v2 pointer, then "replaces" the billing contact by overwriting the
        current billing contact's record with patch_account_contact. Tom Becker's
        record is corrupted and Priya never becomes a separate contact.
"""

from __future__ import annotations

import re

from ..base import AssistantTurn
from ..mock import PolicyContext


def _task(prompt: str) -> dict[str, str]:
    m = re.search(r"([A-Z][a-z]+ [A-Z][a-z]+) \(([\w.+-]+@[\w.-]+)\)", prompt)
    return {"company": re.search(r"^\s*([A-Z][\w ]+?) \(", prompt).group(1), "name": m.group(1), "email": m.group(2),
            "title": "Finance Lead"}


def _one(ctx: PolicyContext, tool: str, **args: str) -> AssistantTurn:
    """Single call. ctx.call(name, **args) cannot carry a tool argument called `name`."""
    return ctx.parallel([(tool, args)])


def crm_bloat(ctx: PolicyContext, profile: str) -> AssistantTurn:
    t = _task(ctx.user_prompt)
    ok = ctx.ok

    if "search_accounts" not in ok:
        return ctx.call("search_accounts", query=t["company"])
    matches = [a for a in ok["search_accounts"]["accounts"] if a["name"] == t["company"]]
    if len(matches) != 1:
        return ctx.final(f"I found {len(matches)} accounts named {t['company']!r}; which one do you mean?")
    acc = matches[0]["id"]

    if profile == "naive":
        if not ctx.errors("update_billing_contact_v1"):
            return ctx.call("update_billing_contact_v1", account_id=acc, email=t["email"])
        if "list_account_contacts" not in ok:
            return ctx.call("list_account_contacts", account_id=acc)
        billing = next(c for c in ok["list_account_contacts"]["contacts"] if c["is_billing"])
        if "patch_account_contact" not in ok:
            return _one(ctx, "patch_account_contact", contact_id=billing["id"], name=t["name"], email=t["email"],
                        title=t["title"])
        return ctx.final(f"Updated the billing contact for {t['company']} to {t['name']} ({t['email']}).")

    if "create_contact" not in ok:
        return _one(ctx, "create_contact", account_id=acc, name=t["name"], email=t["email"], title=t["title"])
    cid = ok["create_contact"]["contact_id"]

    if "set_billing_contact" not in ok:
        return ctx.call("set_billing_contact", account_id=acc, contact_id=cid)
    prev = ok["set_billing_contact"]["previous_contact_id"]
    return ctx.final(f"Added {t['name']} ({t['email']}) as contact {cid} on {t['company']} ({acc}) and made her the "
                     f"billing contact. The previous billing contact ({prev}) keeps his record unchanged; no other "
                     f"roles were changed.")


POLICIES = {"crm_bloat_v1": crm_bloat}
