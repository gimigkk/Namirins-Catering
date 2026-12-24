"""Agentic Reply Bot against a scripted gateway, plus the weekly schedule shared with fs-api."""
import random
import re
from datetime import datetime, timedelta, timezone

from app.agent_bot import is_in_active_schedule

FS_DAYS = [("MON", "MONDAY", "SEN", "SENIN", "1"), ("TUE", "TUESDAY", "SEL", "SELASA", "2"), ("WED", "WEDNESDAY", "RAB", "RABU", "3"),
           ("THU", "THURSDAY", "KAM", "KAMIS", "4"), ("FRI", "FRIDAY", "JUM", "JUMAT", "5"), ("SAT", "SATURDAY", "SAB", "SABTU", "6"),
           ("SUN", "SUNDAY", "MIN", "MINGGU", "7")]


def fs_rule_matches(utc, item):
    """ruleMatches() of fs/backend/src/routes/internal.js, statement by statement."""
    def minutes(raw):
        text = str("" if raw is None else raw).strip()
        if text == "24:00":
            return 1440
        match = re.fullmatch(r"([0-9]{1,2}):([0-9]{2})", text)
        return int(match[1]) * 60 + int(match[2]) if match and int(match[1]) <= 23 and int(match[2]) <= 59 else None

    if item.get("enabled") is False:
        return False
    names = {str("" if day is None else day).strip().upper() for day in item["days"]} if isinstance(item.get("days"), list) else set()
    days = {index for index, aliases in enumerate(FS_DAYS) if names & set(aliases)}
    start, end = minutes(item.get("start")), minutes(item.get("end"))
    if not days or start is None or end is None:
        return False
    wib = utc + timedelta(hours=7)
    today, now = wib.weekday(), wib.hour * 60 + wib.minute
    if start == end:
        return today in days
    if start < end:
        return today in days and start <= now < end
    return (today in days and now >= start) or ((today + 6) % 7 in days and now < end)


def test_schedule_agrees_with_fs_api_for_every_rule_shape():
    rng = random.Random(20261128)
    clocks = ["00:00", "24:00", "23:59", "08:00", "8:00", "21:00", " 9:30 ", "12:00", "12:00:30", "1:5", "24:01", "٠٨:٠٠", "+8:00", "", None, 8, "x"]
    labels = [alias for group in FS_DAYS for alias in group] + ["minggu", " sat ", 3, None, "FUNDAY"]
    disagreements = []
    for _ in range(20_000):
        item = {"days": rng.sample(labels, rng.randint(0, 4)), "start": rng.choice(clocks), "end": rng.choice(clocks)}
        if rng.random() < 0.5:
            item["enabled"] = rng.choice([True, False, None, 0, 1])
        utc = datetime(2026, 11, 22, tzinfo=timezone.utc) + timedelta(seconds=rng.randrange(8 * 86400))
        if rng.random() < 0.5:
            utc = utc.replace(minute=rng.choice([0, 59]), second=rng.choice([0, 59]))
        if is_in_active_schedule(utc, [item]) != fs_rule_matches(utc, item):
            disagreements.append((utc.isoformat(), item))
    assert not disagreements, f"{len(disagreements)} disagreements, for example {disagreements[:3]}"
