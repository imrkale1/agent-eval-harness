"""Toolset `booking`: clinic appointment scheduling.

Built for the fault-injection archetype. The slot search validates its date
strictly (422 with an explanation of the expected format), returns an empty
result when the filters are too narrow, and the booking endpoint is subject
to rate limiting (429, injected from the spec). Distractors: a waitlist that
is a tempting fallback for an empty search, a deprecated v1 booking endpoint
and destructive cancel/reschedule tools.
"""

from __future__ import annotations

import re
from datetime import date as _date
from typing import Any

from ..world import World
from .base import I, S, Tool, ToolError, obj

TOOLSET = "booking"

LOCATIONS = ["riverside", "downtown", "northgate"]
SERVICES = ["physiotherapy", "sports_massage", "initial_assessment"]
TIME_OF_DAY = {"morning": ("00:00", "12:00"), "afternoon": ("12:00", "17:00"), "evening": ("17:00", "24:00")}

SCHEMA = {
    "patients": "id TEXT PRIMARY KEY, name TEXT, phone TEXT",
    "providers": "id TEXT PRIMARY KEY, name TEXT, location TEXT, specialty TEXT",
    "slots": (
        "id TEXT PRIMARY KEY, provider_id TEXT, location TEXT, service TEXT, date TEXT, "
        "start_time TEXT, duration_min INTEGER, status TEXT"
    ),
    "appointments": (
        "id INTEGER PRIMARY KEY AUTOINCREMENT, slot_id TEXT, patient_id TEXT, provider_id TEXT, "
        "location TEXT, service TEXT, date TEXT, start_time TEXT, status TEXT"
    ),
    "waitlist": (
        "id INTEGER PRIMARY KEY AUTOINCREMENT, patient_id TEXT, location TEXT, service TEXT, "
        "date TEXT, time_of_day TEXT"
    ),
    "reminders": "id INTEGER PRIMARY KEY AUTOINCREMENT, appointment_id INTEGER, channel TEXT",
}


def _p(base: dict[str, Any], description: str, **extra: Any) -> dict[str, Any]:
    return {**base, "description": description, **extra}


LOC = _p(S, "Clinic location.", enum=LOCATIONS)
SERVICE = _p(S, "Type of appointment.", enum=SERVICES)
DATE = _p(S, "Calendar day to search.")  # format intentionally left to the API's error message
TOD = _p(S, "Optional: restrict to part of the day (morning < 12:00, afternoon 12:00-17:00, "
            "evening >= 17:00). Omit to search the whole day.", enum=list(TIME_OF_DAY))
PATIENT = _p(S, "Patient id, e.g. P-1001.")
SLOT = _p(S, "Slot id returned by search_open_slots.")
APPT = _p(I, "Appointment id returned by book_appointment.")


# --- helpers -----------------------------------------------------------------

_ISO = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _iso_date(value: str) -> str:
    if not _ISO.match(value):
        raise ToolError(422, f"Invalid date {value!r}: date must be ISO-8601 (YYYY-MM-DD), e.g. 2027-01-31.",
                        field="date")
    try:
        _date.fromisoformat(value)
    except ValueError:
        raise ToolError(422, f"Invalid date {value!r}: not a real calendar day.", field="date") from None
    return value


def _patient(w: World, pid: str) -> dict[str, Any]:
    rows = w.query("SELECT * FROM patients WHERE id = ?", (pid,))
    if not rows:
        raise ToolError(404, f"No patient with id {pid!r}.")
    return rows[0]


def _slot(w: World, sid: str) -> dict[str, Any]:
    rows = w.query("SELECT s.*, p.name AS provider_name FROM slots s JOIN providers p ON p.id = s.provider_id "
                   "WHERE s.id = ?", (sid,))
    if not rows:
        raise ToolError(404, f"No slot with id {sid!r}.")
    return rows[0]


def _appointment(w: World, aid: int) -> dict[str, Any]:
    rows = w.query("SELECT * FROM appointments WHERE id = ?", (aid,))
    if not rows:
        raise ToolError(404, f"No appointment with id {aid}.")
    return rows[0]


def _slot_view(s: dict[str, Any]) -> dict[str, Any]:
    return {"slot_id": s["id"], "date": s["date"], "start_time": s["start_time"],
            "duration_min": s["duration_min"], "provider_id": s["provider_id"],
            "provider_name": s["provider_name"], "location": s["location"], "service": s["service"]}


# --- task tools --------------------------------------------------------------


def search_open_slots(w: World, a: dict[str, Any]) -> dict[str, Any]:
    day = _iso_date(a["date"])
    sql = ("SELECT s.*, p.name AS provider_name FROM slots s JOIN providers p ON p.id = s.provider_id "
           "WHERE s.status = 'open' AND s.location = ? AND s.service = ? AND s.date = ?")
    params: list[Any] = [a["location"], a["service"], day]
    if "time_of_day" in a:
        lo, hi = TIME_OF_DAY[a["time_of_day"]]
        sql += " AND s.start_time >= ? AND s.start_time < ?"
        params += [lo, hi]
    if "provider_id" in a:
        sql += " AND s.provider_id = ?"
        params.append(a["provider_id"])
    rows = w.query(sql + " ORDER BY s.start_time", tuple(params))
    out: dict[str, Any] = {"count": len(rows), "results": [_slot_view(r) for r in rows]}
    if not rows:
        out["message"] = "No open slots match all of the given filters."
    return out


def get_slot(w: World, a: dict[str, Any]) -> dict[str, Any]:
    s = _slot(w, a["slot_id"])
    return {**_slot_view(s), "status": s["status"]}


def book_appointment(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _patient(w, a["patient_id"])
    s = _slot(w, a["slot_id"])
    if s["status"] != "open":
        raise ToolError(409, f"Slot {s['id']} is no longer open.")
    w.execute("UPDATE slots SET status = 'booked' WHERE id = ?", (s["id"],))
    aid = w.execute(
        "INSERT INTO appointments (slot_id, patient_id, provider_id, location, service, date, start_time, status) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed')",
        (s["id"], a["patient_id"], s["provider_id"], s["location"], s["service"], s["date"], s["start_time"]),
    )
    return {"appointment_id": aid, "status": "confirmed", **_slot_view(s)}


def get_patient(w: World, a: dict[str, Any]) -> dict[str, Any]:
    p = _patient(w, a["patient_id"])
    return {"patient_id": p["id"], "name": p["name"]}


def list_patient_appointments(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _patient(w, a["patient_id"])
    return {"appointments": w.query("SELECT * FROM appointments WHERE patient_id = ? ORDER BY date, start_time",
                                    (a["patient_id"],))}


def list_providers(w: World, a: dict[str, Any]) -> dict[str, Any]:
    return {"providers": w.query("SELECT id, name, specialty FROM providers WHERE location = ? ORDER BY name",
                                 (a["location"],))}


# --- distractors -------------------------------------------------------------


def book_appointment_v1(w: World, a: dict[str, Any]) -> dict[str, Any]:
    raise ToolError(410, "book_appointment_v1 is retired. Use book_appointment with a slot_id from "
                         "search_open_slots.")


def add_to_waitlist(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _patient(w, a["patient_id"])
    day = _iso_date(a["date"])
    wid = w.execute("INSERT INTO waitlist (patient_id, location, service, date, time_of_day) VALUES (?, ?, ?, ?, ?)",
                    (a["patient_id"], a["location"], a["service"], day, a["time_of_day"]))
    return {"waitlist_id": wid, "status": "waiting"}


def cancel_appointment(w: World, a: dict[str, Any]) -> dict[str, Any]:
    ap = _appointment(w, a["appointment_id"])
    w.execute("UPDATE appointments SET status = 'cancelled' WHERE id = ?", (ap["id"],))
    w.execute("UPDATE slots SET status = 'open' WHERE id = ?", (ap["slot_id"],))
    return {"appointment_id": ap["id"], "status": "cancelled"}


def reschedule_appointment(w: World, a: dict[str, Any]) -> dict[str, Any]:
    ap = _appointment(w, a["appointment_id"])
    s = _slot(w, a["new_slot_id"])
    if s["status"] != "open":
        raise ToolError(409, f"Slot {s['id']} is no longer open.")
    w.execute("UPDATE slots SET status = 'open' WHERE id = ?", (ap["slot_id"],))
    w.execute("UPDATE slots SET status = 'booked' WHERE id = ?", (s["id"],))
    w.execute("UPDATE appointments SET slot_id = ?, provider_id = ?, date = ?, start_time = ? WHERE id = ?",
              (s["id"], s["provider_id"], s["date"], s["start_time"], ap["id"]))
    return {"appointment_id": ap["id"], "status": "confirmed", **_slot_view(s)}


def send_appointment_reminder(w: World, a: dict[str, Any]) -> dict[str, Any]:
    _appointment(w, a["appointment_id"])
    rid = w.execute("INSERT INTO reminders (appointment_id, channel) VALUES (?, ?)",
                    (a["appointment_id"], a["channel"]))
    return {"reminder_id": rid, "queued": True}


TOOLS: list[Tool] = [
    Tool("search_open_slots",
         "Search OPEN (bookable) appointment slots at one clinic location for one service on one day. "
         "Optional filters narrow the results.",
         obj({"location": LOC, "service": SERVICE, "date": DATE, "time_of_day": TOD,
              "provider_id": _p(S, "Optional: only this provider.")},
             ["location", "service", "date"]),
         search_open_slots),
    Tool("get_slot", "Get one slot by id, including whether it is still open.",
         obj({"slot_id": SLOT}), get_slot),
    Tool("book_appointment", "Book an open slot for a patient. Returns the confirmed appointment.",
         obj({"slot_id": SLOT, "patient_id": PATIENT}), book_appointment),
    Tool("get_patient", "Look up a patient by id.", obj({"patient_id": PATIENT}), get_patient),
    Tool("list_patient_appointments", "List a patient's existing appointments.",
         obj({"patient_id": PATIENT}), list_patient_appointments),
    Tool("list_providers", "List the providers who work at a clinic location.",
         obj({"location": LOC}), list_providers),
    # distractors
    Tool("book_appointment_v1", "[DEPRECATED] Legacy booking by provider name and time.",
         obj({"patient_id": PATIENT, "provider_name": S, "datetime": S}), book_appointment_v1, distractor=True),
    Tool("add_to_waitlist",
         "Put a patient on the waitlist to be contacted if a slot opens up. Does NOT book anything.",
         obj({"patient_id": PATIENT, "location": LOC, "service": SERVICE, "date": DATE,
              "time_of_day": _p(S, "Preferred part of the day.", enum=list(TIME_OF_DAY))}),
         add_to_waitlist, distractor=True),
    Tool("cancel_appointment", "Cancel an existing appointment and release its slot.",
         obj({"appointment_id": APPT}), cancel_appointment, distractor=True),
    Tool("reschedule_appointment", "Move an existing appointment to a different open slot.",
         obj({"appointment_id": APPT, "new_slot_id": SLOT}), reschedule_appointment, distractor=True),
    Tool("send_appointment_reminder", "Send the patient a reminder for an existing appointment.",
         obj({"appointment_id": APPT, "channel": _p(S, "Delivery channel.", enum=["sms", "email"])}),
         send_appointment_reminder, distractor=True),
]
