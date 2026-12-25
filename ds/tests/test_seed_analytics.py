"""ds/seed_analytics.sql: rendering, agreement with the synthetic CSV, and behaviour on the migrated schema."""
import csv
import os
import re
import subprocess
from collections import defaultdict
from datetime import date
from pathlib import Path
from uuid import uuid4

import pytest

from ds.analytics.seed import render_seed

ROOT = Path(__file__).resolve().parents[2]
SEED = ROOT / "ds" / "seed_analytics.sql"


def csv_metrics():
    totals = defaultdict(lambda: [0, 0])
    with (ROOT / "ds/data_public/namirims_synthetic_ops.csv").open(encoding="utf-8", newline="") as source:
        for row in csv.DictReader(source):
            bucket = totals[date.fromisoformat(row["service_date"]), row["session"], row["dorm_cluster"]]
            bucket[0] += int(row["scheduled_count"])
            bucket[1] += int(row["skipped_count"])
    return [{"metric_date": day, "session": session, "dorm_cluster": dorm, "scheduled_count": scheduled, "skipped_count": skipped,
             "skip_rate": skipped / scheduled if scheduled else 0.0} for (day, session, dorm), (scheduled, skipped) in sorted(totals.items())]


def seeded_forecast():
    rows = re.findall(r"\(DATE '([\d-]+)', '(\w+)', '([\w ]+)', (\d+)\)", SEED.read_text(encoding="utf-8"))
    return {(date.fromisoformat(day), session, dorm): int(count) for day, session, dorm, count in rows}


def test_committed_seed_is_exactly_what_the_csv_renders():
    rendered = render_seed(seeded_forecast(), csv_metrics(), "LightGBM", date(2026, 12, 6))
    assert rendered == SEED.read_text(encoding="utf-8"), "Rerun notebook 02: the CSV or the renderer changed without the seed"


def test_names_are_quoted_and_days_without_a_schedule_have_no_rate():
    day, dorm = date(2026, 12, 7), "Kost D'Ramaga'); DROP TABLE users; --"
    metric = {"metric_date": day, "session": "morning", "dorm_cluster": dorm, "scheduled_count": 0, "skipped_count": 0, "skip_rate": 0.0}
    sql = render_seed({(day, "morning", dorm): 0}, [metric, {**metric, "scheduled_count": 3, "skipped_count": 1, "skip_rate": 1 / 3}], "O'Model", day)
    quoted = "'Kost D''Ramaga''); DROP TABLE users; --'"
    assert f"(DATE '2026-12-07', 'morning', {quoted}, 0)" in sql and "'O''Model'" in sql
    assert f"(DATE '2026-12-07', {quoted}, 'morning', 0, 0, NULL, 'synthetic')" in sql, "0 of 0 meals is no rate, not 0%"
    assert f"{quoted}, 'morning', 3, 1, {1 / 3}, 'synthetic')" in sql


def test_seed_is_one_transaction():
    statements = [line for line in SEED.read_text(encoding="utf-8").splitlines() if line and not line.startswith("--")]
    assert statements[0] == "BEGIN;" and statements[-1] == "COMMIT;"


@pytest.fixture
def psql():
    """Run SQL in a migrated disposable database. Needs DATABASE_URL, psql, node and fs/backend dependencies."""
    server = os.environ["DATABASE_URL"]
    name = f"nt_seed_{uuid4().hex}"
    url = re.sub(r"/[^/?]+(\?|$)", rf"/{name}\1", server)

    def run(target, *arguments):
        done = subprocess.run(["psql", "-d", target, "-X", "-q", "-A", "-t", "-F", "|", "-v", "ON_ERROR_STOP=1", *arguments],
                              capture_output=True, encoding="utf-8", timeout=120)
        assert done.returncode == 0, done.stderr
        return done.stdout.splitlines()

    run(server, "-c", f'CREATE DATABASE "{name}"')
    try:
        migrated = subprocess.run(["node", "src/db/cli.js", "migrate"], cwd=ROOT / "fs/backend", env={**os.environ, "DATABASE_URL": url},
                                  capture_output=True, encoding="utf-8", timeout=120)
        assert migrated.returncode == 0, migrated.stderr
        yield lambda *arguments: run(url, *arguments)
    finally:
        run(server, "-c", f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')


@pytest.mark.integration
@pytest.mark.slow
def test_seed_runs_twice_on_postgres_and_matches_the_csv(psql):
    snapshots = []
    for _ in range(2):
        psql("-f", str(SEED))
        snapshots.append([psql("-c", query) for query in (
            "SELECT metric_date, session, dorm_cluster, scheduled_count, skipped_count, skip_rate IS NULL, source FROM ds_skip_metrics ORDER BY 1, 2, 3",
            "SELECT forecast_date, session, dorm_cluster, predicted_portions FROM ds_demand_forecasts ORDER BY 1, 2, 3",
            "SELECT e.source, e.model_name, e.expected_slots, e.published_slots, e.training_start, e.training_end, j.status "
            "FROM ds_forecast_editions e JOIN ds_forecast_jobs j ON j.id = e.job_id",
        )])
    assert snapshots[0] == snapshots[1], "Running the seed again must change nothing"
    metrics, forecasts, editions = snapshots[0]
    expected = [f"{r['metric_date']}|{r['session']}|{r['dorm_cluster']}|{r['scheduled_count']}|{r['skipped_count']}|"
                f"{'f' if r['scheduled_count'] else 't'}|synthetic" for r in csv_metrics()]
    assert sorted(metrics) == sorted(expected) and len(metrics) == 84 * 6
    assert sorted(forecasts) == sorted(f"{day}|{session}|{dorm}|{count}" for (day, session, dorm), count in seeded_forecast().items())
    assert len(forecasts) == 42 and editions == ["synthetic|LightGBM|42|42|2026-09-14|2026-12-06|SUCCEEDED"]
    rate, = psql("-c", "SELECT round(100.0 * sum(skipped_count) / sum(scheduled_count), 2) FROM ds_skip_metrics")
    assert rate == "8.52", "README and dashboard state a weighted skip rate of 8.52%"


@pytest.mark.integration
@pytest.mark.slow
def test_seed_never_replaces_a_forecast_that_is_already_published(psql):
    psql("-c", """
        INSERT INTO ds_forecast_jobs (id, request_key, cycle_start, cycle_end, origin, trigger, source, status)
        VALUES ('11111111-1111-4111-8111-111111111111', 'live', '2026-12-21', '2027-01-03', '2026-12-21', 'automatic', 'operational', 'SUCCEEDED');
        INSERT INTO ds_forecast_editions (job_id, cycle_start, cycle_end, origin, published_at, source, model_name, model_version, expected_slots, published_slots)
        VALUES ('11111111-1111-4111-8111-111111111111', '2026-12-21', '2027-01-03', '2026-12-21', NOW(), 'operational', 'm', 'v', 84, 84)""")
    psql("-f", str(SEED))
    assert psql("-c", "SELECT source FROM ds_forecast_editions") == ["operational"], "Demo data must not hide the live edition"
    assert psql("-c", "SELECT count(*) FROM ds_demand_forecasts") == ["0"]
