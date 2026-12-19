"""Reference descriptive skip analytics for finalized, aggregate operational slots."""

from collections import Counter
from datetime import date
from itertools import product

SESSIONS = ("morning", "afternoon")
DORMS = ("Asrama IPB", "Asrama Cifor", "Kost")
SERIES = set(product(SESSIONS, DORMS))


def snapshot_counts(deliveries: list[dict]) -> list[dict]:
    """Count final statuses for one closed session; callers must establish closure."""
    counts = Counter()
    ids = set()
    for row in deliveries:
        if row.keys() != {"delivery_id", "dorm_cluster", "status"} or row["delivery_id"] in ids:
            raise ValueError("Invalid or duplicate final delivery.")
        ids.add(row["delivery_id"])
        status = row["status"]
        if status not in ("DELIVERED", "SKIPPED", "CANCELLED"):
            raise ValueError("Session is not completely finalized.")
        if status == "CANCELLED":
            continue
        dorm = row["dorm_cluster"] if row["dorm_cluster"] in DORMS else "Kost"
        counts[dorm, status] += 1
    return [
        {"dorm_cluster": dorm, "delivered_count": counts[dorm, "DELIVERED"],
         "skipped_count": counts[dorm, "SKIPPED"],
         "scheduled_count": counts[dorm, "DELIVERED"] + counts[dorm, "SKIPPED"]}
        for dorm in DORMS
    ]


def aggregate_skip(rows: list[dict], *, dorm: str = "all", session: str = "all") -> dict:
    """Exclude incomplete dates; aggregate counts before calculating a weighted rate."""
    if dorm not in (*DORMS, "all") or session not in (*SESSIONS, "all"):
        raise ValueError("Invalid filter.")
    by_day = {}
    for row in rows:
        key = (row["session"], row["dorm_cluster"])
        day = date.fromisoformat(row["metric_date"])
        counts = row["scheduled_count"], row["skipped_count"]
        if key not in SERIES or any(type(n) is not int for n in counts) or not 0 <= counts[1] <= counts[0]:
            raise ValueError("Invalid aggregate row.")
        if key in by_day.setdefault(day, {}):
            raise ValueError("Duplicate aggregate row.")
        by_day[day][key] = counts
    complete = {day: values for day, values in by_day.items() if values.keys() == SERIES}
    scheduled = skipped = 0
    for values in complete.values():
        for (row_session, row_dorm), (row_scheduled, row_skipped) in values.items():
            if dorm in ("all", row_dorm) and session in ("all", row_session):
                scheduled += row_scheduled
                skipped += row_skipped
    return {"scheduled_count": scheduled, "skipped_count": skipped,
            "skip_rate": skipped / scheduled if scheduled else None,
            "complete_days": len(complete),
            "incomplete_dates": sorted(day.isoformat() for day in by_day.keys() - complete.keys())}
