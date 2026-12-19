import pytest

from ds.analytics.skip_metrics import DORMS, SESSIONS, aggregate_skip, snapshot_counts


def test_final_statuses_and_unassigned_mapping():
    rows = [{"delivery_id": i, "dorm_cluster": "UNASSIGNED", "status": status}
            for i, status in enumerate(["DELIVERED"] * 80 + ["SKIPPED"] * 20 + ["CANCELLED"] * 5)]
    assert snapshot_counts(rows)[-1] == {"dorm_cluster": "Kost", "delivered_count": 80,
                                        "skipped_count": 20, "scheduled_count": 100}
    with pytest.raises(ValueError, match="finalized"):
        snapshot_counts([{"delivery_id": 1, "dorm_cluster": "Kost", "status": "SCHEDULED"}])
    with pytest.raises(ValueError, match="duplicate"):
        snapshot_counts([rows[0], rows[0]])


def test_weighted_rate_and_incomplete_dates():
    rows = []
    for day, scheduled, skipped in [("2026-12-21", 2, 1), ("2026-12-22", 98, 9), ("2026-12-23", 100, 100)]:
        for session in SESSIONS:
            for dorm in DORMS:
                if day == "2026-12-23" and session == "afternoon":
                    continue
                rows.append({"metric_date": day, "session": session, "dorm_cluster": dorm,
                             "scheduled_count": scheduled if (session, dorm) == ("morning", "Kost") else 0,
                             "skipped_count": skipped if (session, dorm) == ("morning", "Kost") else 0})
    assert aggregate_skip(rows, dorm="Kost", session="morning") == {
        "scheduled_count": 100, "skipped_count": 10, "skip_rate": 0.1,
        "complete_days": 2, "incomplete_dates": ["2026-12-23"]}
    assert aggregate_skip(rows, session="afternoon")["skip_rate"] is None
