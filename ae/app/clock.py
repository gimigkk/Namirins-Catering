"""WIB clock helpers for agent responses and schedules."""
from datetime import date, datetime, time, timedelta
import re
from typing import Any, Dict, Optional
from zoneinfo import ZoneInfo

WIB = ZoneInfo("Asia/Jakarta")
LUNCH_CUTOFF = time(21, 0)
DINNER_CUTOFF = time(12, 0)
_TIME_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")

DEFAULT_SKIP_CUTOFFS: Dict[str, Any] = {
    "morning_time": "21:00",
    "morning_day_offset": -1,
    "afternoon_time": "12:00",
    "afternoon_day_offset": 0,
}


def to_wib_naive(dt: datetime) -> datetime:
    return dt.astimezone(WIB).replace(tzinfo=None) if dt.tzinfo else dt


def parse_clock(value: str) -> datetime:
    return to_wib_naive(datetime.fromisoformat(value.replace("Z", "+00:00")))


def _offset_minutes(time_str: str, day_offset: int) -> int:
    hh, mm = map(int, time_str.split(":"))
    return day_offset * 1440 + hh * 60 + mm


def parse_skip_cutoffs(raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if not isinstance(raw, dict):
        return dict(DEFAULT_SKIP_CUTOFFS)
    m_time = raw.get("morning_time")
    a_time = raw.get("afternoon_time")
    m_off = raw.get("morning_day_offset")
    a_off = raw.get("afternoon_day_offset")
    if (
        isinstance(m_time, str) and _TIME_RE.match(m_time)
        and isinstance(a_time, str) and _TIME_RE.match(a_time)
        and m_off in (-1, 0) and a_off in (-1, 0)
        and not isinstance(m_off, bool) and not isinstance(a_off, bool)
        and _offset_minutes(m_time, m_off) < _offset_minutes(a_time, a_off)
    ):
        return {
            "morning_time": m_time,
            "morning_day_offset": m_off,
            "afternoon_time": a_time,
            "afternoon_day_offset": a_off,
        }
    return dict(DEFAULT_SKIP_CUTOFFS)


def cutoff_datetime(target_date: date, meal: str, cutoffs: Optional[Dict[str, Any]] = None) -> datetime:
    cfg = parse_skip_cutoffs(cutoffs)
    if meal in ("lunch", "morning"):
        hh, mm = map(int, cfg["morning_time"].split(":"))
        return datetime.combine(target_date + timedelta(days=cfg["morning_day_offset"]), time(hh, mm))
    hh, mm = map(int, cfg["afternoon_time"].split(":"))
    return datetime.combine(target_date + timedelta(days=cfg["afternoon_day_offset"]), time(hh, mm))


def cutoff_label(meal: str, cutoffs: Optional[Dict[str, Any]] = None) -> str:
    cfg = parse_skip_cutoffs(cutoffs)
    if meal in ("lunch", "morning"):
        return f"{cfg['morning_time']} (H-1)" if cfg["morning_day_offset"] == -1 else cfg["morning_time"]
    return f"{cfg['afternoon_time']} (H-1)" if cfg["afternoon_day_offset"] == -1 else cfg["afternoon_time"]
