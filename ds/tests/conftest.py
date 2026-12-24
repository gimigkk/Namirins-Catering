import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

LEVELS = {"unit", "integration", "eval"}


def pytest_collection_modifyitems(items):
    for item in items:
        if not LEVELS & {mark.name for mark in item.iter_markers()}:
            item.add_marker(pytest.mark.unit)
