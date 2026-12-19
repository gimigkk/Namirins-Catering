import json
import subprocess
import sys
from datetime import date, timedelta
from pathlib import Path

import pytest

from ds.forecasting import runner


@pytest.fixture(scope="module")
def synthetic_history():
    return runner.read_synthetic_history()


@pytest.mark.parametrize("model_name", [runner.NAIVE, runner.LIGHTGBM])
def test_forecast_is_unchanged_when_all_horizon_actuals_are_replaced(synthetic_history, model_name):
    origin = date(2026, 11, 23)
    training = {key: count for key, count in synthetic_history.items() if key[0] < date(2026, 11, 9)}
    model = runner.fit_lightgbm(training) if model_name == runner.LIGHTGBM else None
    expected = runner.forecast_at(origin, synthetic_history, model, synthetic=True)
    changed = {key: count + 1000 if key[0] >= origin else count for key, count in synthetic_history.items()}

    assert len(expected) == 84
    assert runner.forecast_at(origin, changed, model, synthetic=True) == expected


def test_second_week_lags_use_forecast_from_first_week():
    class PreviousWeekPlusOne:
        def predict(self, matrix, **_):
            return matrix[:, -1] + 1

    origin = date(2026, 12, 7)
    history = {
        (origin - timedelta(days=offset), *series): 10
        for offset in range(1, 8)
        for series in runner.SERIES
    }
    predictions = runner.forecast_at(origin, history, PreviousWeekPlusOne(), synthetic=False)

    assert {value for key, value in predictions.items() if key[0] < origin + runner.ONE_WEEK} == {11}
    assert {value for key, value in predictions.items() if key[0] >= origin + runner.ONE_WEEK} == {12}


def test_backtest_keeps_two_separate_origins_and_uses_positive_actuals_for_mape(synthetic_history):
    report = runner.backtest(synthetic_history, synthetic=True)

    assert report["training_end"] == "2026-11-08"
    assert report["validation"]["origin"] == "2026-11-09"
    assert report["holdout"]["origin"] == "2026-11-23"
    validation = report["validation"]["models"]
    assert report["winner"] == min(validation, key=lambda name: (validation[name]["total"]["mae"], name != runner.NAIVE))
    for scores in report["holdout"]["models"].values():
        assert scores["total"]["actual_count"] == 84
        assert scores["total"]["mape_excluded_zero_count"] == 12
        for week in ("week_one", "week_two"):
            assert scores[week]["actual_count"] == 42
            assert scores[week]["mape_excluded_zero_count"] == 6


def test_simulation_reuses_version_and_pattern_with_new_issue_dates(synthetic_history):
    issue_date = date(2026, 12, 14)
    first = runner.issue_forecast(synthetic_history, issue_date, synthetic=True)
    later = runner.issue_forecast(synthetic_history, issue_date + timedelta(days=14), synthetic=True)

    assert first["source"] == later["source"] == "synthetic"
    assert first["model_version"] == later["model_version"]
    assert first["training_end"] == later["training_end"] == "2026-12-06"
    for earlier_point, later_point in zip(first["predictions"], later["predictions"], strict=True):
        earlier_day = date.fromisoformat(earlier_point["forecast_date"])
        assert earlier_point["predicted_portions"] >= 0
        if earlier_day.weekday() == 6:
            assert earlier_point["predicted_portions"] == 0
        assert later_point == {
            **earlier_point, "forecast_date": (earlier_day + timedelta(days=14)).isoformat(),
        }


def actual_rows(issue_date):
    return [
        {
            "service_date": (issue_date - timedelta(days=offset)).isoformat(),
            "session": session,
            "dorm_cluster": dorm,
            "portions": 0 if dorm == "Kost" else 8,
        }
        for offset in range(1, 85)
        for session, dorm in runner.SERIES
    ]


def test_operational_history_distinguishes_explicit_zero_from_missing_data():
    issue_date = date(2027, 3, 15)
    rows = actual_rows(issue_date)
    history = runner.read_operational_history(rows, issue_date)
    assert len(history) == 504
    assert history[date(2027, 3, 14), "morning", "Kost"] == 0
    with pytest.raises(ValueError, match="84 consecutive complete days"):
        runner.read_operational_history([row for row in rows if row != rows[2]], issue_date)
    with pytest.raises(ValueError, match="Duplicate"):
        runner.read_operational_history([*rows, rows[0]], issue_date)
    with pytest.raises(ValueError, match="four aggregate fields"):
        runner.read_operational_history([*rows, {**rows[0], "customer_id": "example"}], issue_date)
    with pytest.raises(ValueError, match="Invalid operational aggregate"):
        runner.read_operational_history([*rows, {**rows[0], "service_date": issue_date.isoformat()}], issue_date)


def test_operational_cli_emits_one_complete_edition_and_learns_sunday_demand():
    issue_date = date(2027, 3, 15)
    result = subprocess.run(
        [sys.executable, "-m", "ds.forecasting.runner", "operational", "--issue-date", issue_date.isoformat()],
        cwd=Path(__file__).resolve().parents[2],
        input=json.dumps(actual_rows(issue_date)),
        capture_output=True,
        text=True,
        check=True,
    )
    edition = json.loads(result.stdout)
    assert edition["source"] == "operational"
    assert edition["model_name"] == runner.NAIVE
    assert edition["training_end"] == "2027-03-14"
    predictions = edition["predictions"]
    assert len(predictions) == 84
    assert {(point["forecast_date"], point["session"], point["dorm_cluster"]) for point in predictions} == {
        ((issue_date + timedelta(days=offset)).isoformat(), session, dorm)
        for offset in range(14)
        for session, dorm in runner.SERIES
    }
    assert {point["predicted_portions"] for point in predictions if point["forecast_date"] == "2027-03-21"} == {0, 8}


@pytest.mark.parametrize("fault", ["missing", "negative", "float"])
def test_issue_rejects_invalid_prediction_payload(monkeypatch, synthetic_history, fault):
    monkeypatch.setattr(runner, "backtest", lambda *args, **kwargs: {"winner": runner.NAIVE})
    forecast_at = runner.forecast_at

    def invalid_forecast(*args, **kwargs):
        predictions = forecast_at(*args, **kwargs)
        key = next(iter(predictions))
        if fault == "missing":
            del predictions[key]
        else:
            predictions[key] = -1 if fault == "negative" else 1.5
        return predictions

    monkeypatch.setattr(runner, "forecast_at", invalid_forecast)
    with pytest.raises(ValueError, match="84 unique nonnegative integer predictions"):
        runner.issue_forecast(synthetic_history, date(2026, 12, 14), synthetic=True)


@pytest.mark.parametrize("payload", ["{", "[]", '[{"service_date":"2027-03-14"}]'])
def test_invalid_cli_has_no_output_payload(payload):
    result = subprocess.run(
        [sys.executable, "-m", "ds.forecasting.runner", "operational", "--issue-date", "2027-03-15"],
        cwd=Path(__file__).resolve().parents[2],
        input=payload,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 2
    assert not result.stdout
    assert result.stderr.strip()


def test_updated_actuals_trigger_new_operational_edition():
    origin = date(2027, 3, 15)
    rows = actual_rows(origin)
    first = runner.issue_forecast(runner.read_operational_history(rows, origin), origin, synthetic=False)
    assert first == runner.issue_forecast(runner.read_operational_history(list(reversed(rows)), origin), origin, synthetic=False)
    for offset in range(14):
        rows.extend({
            "service_date": (origin + timedelta(days=offset)).isoformat(),
            "session": session,
            "dorm_cluster": dorm,
            "portions": 12 if dorm == "Kost" else 25,
        } for session, dorm in runner.SERIES)
    following = origin + timedelta(days=14)
    second = runner.issue_forecast(runner.read_operational_history(rows, following), following, synthetic=False)
    assert second["training_end"] == "2027-03-28"
    assert len(second["predictions"]) == 84
    assert first["model_version"] != second["model_version"]
    assert [p["predicted_portions"] for p in first["predictions"]] != [p["predicted_portions"] for p in second["predictions"]]


def test_manual_synthetic_origin_aligns_weekdays_and_ends_cycle(synthetic_history):
    monday = date(2026, 12, 21)
    first = runner.issue_forecast(synthetic_history, monday, synthetic=True)
    wednesday = monday + timedelta(days=2)
    manual = runner.issue_forecast(synthetic_history, wednesday, synthetic=True, cycle_end=monday + timedelta(days=13))
    assert manual['predictions'] == first['predictions'][12:]
    assert len(manual['predictions']) == 72
    assert manual['model_version'] == first['model_version']
    assert all(row['predicted_portions'] == 0 for row in manual['predictions'] if date.fromisoformat(row['forecast_date']).weekday() == 6)


def test_evaluate_edition_handles_partial_weeks_and_missing_actuals():
    start = date(2026, 12, 21)
    key = (start + timedelta(days=8), 'morning', 'Kost')
    assert runner.evaluate_edition({key: 4}, {}, start)['status'] == 'pending'
    result = runner.evaluate_edition({key: 4}, {key: 0}, start)
    assert result['week_one']['mae'] is None
    assert result['week_two']['mae'] == 4
    assert result['total']['mape_percent'] is None
    assert result['total']['mape_excluded_zero_count'] == 1
