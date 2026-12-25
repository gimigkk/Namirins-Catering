import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

LEVELS = {"unit", "integration", "eval"}


def pytest_report_header():
    return None if os.environ.get("DATABASE_URL") else "PostgreSQL seed tests deselected: set DATABASE_URL to a disposable PG16 with CREATEDB"


def pytest_collection_modifyitems(config, items):
    if not os.environ.get("DATABASE_URL"):
        needs_pg = [item for item in items if "psql" in getattr(item, "fixturenames", ())]
        config.hook.pytest_deselected(items=needs_pg)
        items[:] = [item for item in items if item not in needs_pg]
    for item in items:
        if not LEVELS & {mark.name for mark in item.iter_markers()}:
            item.add_marker(pytest.mark.unit)
