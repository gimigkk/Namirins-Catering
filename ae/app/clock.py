"""WIB clock helpers for agent responses and schedules."""
from datetime import datetime, time
from zoneinfo import ZoneInfo

WIB = ZoneInfo("Asia/Jakarta")
LUNCH_CUTOFF = time(0, 0)
DINNER_CUTOFF = time(12, 0)


def to_wib_naive(dt: datetime) -> datetime:
    return dt.astimezone(WIB).replace(tzinfo=None) if dt.tzinfo else dt


def parse_clock(value: str) -> datetime:
    return to_wib_naive(datetime.fromisoformat(value.replace("Z", "+00:00")))
