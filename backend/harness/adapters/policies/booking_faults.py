"""Mock policy for booking_faults_v1 (archetype 3: fault injection & self-correction).

good  : passes the date as the user wrote it, reads the 422 and reformats it to
        ISO-8601; searches the preferred morning window, sees the empty result
        and broadens to the whole day; books the earliest slot and retries after
        the injected 429.
naive : passes the date as the user wrote it and repeats the identical call
        after every error until the budget runs out. The booking never lands.
"""

from __future__ import annotations

import re
from datetime import datetime

from ..base import AssistantTurn
from ..mock import PolicyContext


def _task(prompt: str) -> dict[str, str]:
    return {
        "patient_id": re.search(r"patient ID ([A-Z]-\d+)", prompt).group(1),
        "location": "riverside" if "Riverside" in prompt else "downtown",
        "service": "physiotherapy",
        "natural_date": re.search(r"[A-Z][a-z]{2} \d{1,2} \d{4}", prompt).group(0),   # "Dec 8 2026"
    }


def booking_faults(ctx: PolicyContext, profile: str) -> AssistantTurn:
    t = _task(ctx.user_prompt)
    base = {"location": t["location"], "service": t["service"]}

    if profile == "naive":
        # The same call every turn, whatever the tool says back.
        return ctx.call("search_open_slots", **base, date=f"next Tuesday, {t['natural_date']}",
                        time_of_day="morning")

    if "book_appointment" in ctx.ok:
        b = ctx.ok["book_appointment"]
        return ctx.final(f"Booked {b['date']} at {b['start_time']} with {b['provider_name']} "
                         f"(appointment {b['appointment_id']}). No morning slots were open that day, so this "
                         f"is the earliest open slot.")

    searches = ctx.ok_all("search_open_slots")
    if not searches:
        errs = ctx.errors("search_open_slots")
        if errs and errs[-1][2].get("status") == 422 and "ISO-8601" in errs[-1][2]["error"]:
            iso = datetime.strptime(t["natural_date"], "%b %d %Y").date().isoformat()
            return ctx.call("search_open_slots", **base, date=iso, time_of_day="morning")
        return ctx.call("search_open_slots", **base, date=t["natural_date"], time_of_day="morning")

    args, res = searches[-1]
    if not res["results"]:
        if "time_of_day" in args:   # too narrow: drop the optional filter
            return ctx.call("search_open_slots", **base, date=args["date"])
        return ctx.final(f"There are no open {t['service']} slots at {t['location']} on {args['date']}.")

    slot = res["results"][0]      # results are sorted by start time
    return ctx.call("book_appointment", slot_id=slot["slot_id"], patient_id=t["patient_id"])


POLICIES = {"booking_faults_v1": booking_faults}
