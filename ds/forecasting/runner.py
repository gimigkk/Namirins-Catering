"""Backtest and issue one-origin, 14-day demand forecasts for the Namirins pilot."""

import argparse
import csv
import hashlib
import json
import sys
from datetime import date, timedelta
from itertools import product
from math import sqrt
from pathlib import Path
from statistics import mean

import lightgbm as lgb
import numpy as np


SESSIONS = ("morning", "afternoon")
DORMS = ("Asrama IPB", "Asrama Cifor", "Kost")
PACKAGES = ("Paket Harian", "Paket Hemat", "Paket Nikmat", "Paket Kenyang")
SERIES = tuple(product(SESSIONS, DORMS))
SYNTHETIC_CSV = Path(__file__).resolve().parents[1] / "data_public/namirims_synthetic_ops.csv"
HORIZON = 14
MIN_HISTORY_DAYS = 84
ONE_DAY = timedelta(days=1)
ONE_WEEK = timedelta(days=7)
NAIVE = "Seasonal Naive lag 7"
LIGHTGBM = "LightGBM"
BOOST_ROUNDS = 100
LIGHTGBM_PARAMS = {
    "objective": "regression_l1",
    "learning_rate": 0.05,
    "num_leaves": 15,
    "min_data_in_leaf": 10,
    "seed": 42,
    "num_threads": 1,
    "device_type": "cpu",
    "deterministic": True,
    "force_col_wise": True,
    "verbosity": -1,
}

SeriesKey = tuple[date, str, str]
History = dict[SeriesKey, int]


def parse_date(value: str) -> date:
    if isinstance(value, str):
        try:
            parsed = date.fromisoformat(value)
            if parsed.isoformat() == value:
                return parsed
        except ValueError:
            pass
    raise ValueError("Dates must use YYYY-MM-DD.")


def read_synthetic_history() -> History:
    history: History = {}
    package_keys = set()
    with SYNTHETIC_CSV.open(encoding="utf-8", newline="") as source:
        for row in csv.DictReader(source):
            day = parse_date(row["service_date"])
            series = (row["session"], row["dorm_cluster"])
            package = row["package"]
            key = (day, *series, package)
            scheduled = int(row["scheduled_count"])
            skipped = int(row["skipped_count"])
            if (
                series not in SERIES or package not in PACKAGES or key in package_keys
                or row["is_synthetic"] != "true" or not 0 <= skipped <= scheduled
                or (day.weekday() == 6 and scheduled != 0)
            ):
                raise ValueError("Invalid synthetic history row.")
            package_keys.add(key)
            aggregate_key = (day, *series)
            history[aggregate_key] = history.get(aggregate_key, 0) + scheduled - skipped

    if not history:
        raise ValueError("Synthetic history is empty.")
    first_day = min(key[0] for key in history)
    expected = {
        (first_day + timedelta(days=offset), session, dorm, package)
        for offset, (session, dorm), package in product(range(MIN_HISTORY_DAYS), SERIES, PACKAGES)
    }
    if first_day.weekday() != 0 or package_keys != expected:
        raise ValueError("Synthetic history must cover 12 complete Monday–Sunday weeks.")
    return history


def read_operational_history(rows: object, issue_date: date) -> History:
    """Use the uninterrupted complete suffix ending on the day before issuance."""
    if not isinstance(rows, list):
        raise ValueError("Operational input must be a JSON array of aggregate rows.")
    history: History = {}
    for row in rows:
        if not isinstance(row, dict) or row.keys() != {"service_date", "session", "dorm_cluster", "portions"}:
            raise ValueError("Each actual must contain only the four aggregate fields.")
        day = parse_date(row["service_date"])
        series = (row["session"], row["dorm_cluster"])
        portions = row["portions"]
        if series not in SERIES or day >= issue_date or type(portions) is not int or portions < 0:
            raise ValueError("Invalid operational aggregate date, series, or portions.")
        key = (day, *series)
        if key in history:
            raise ValueError("Duplicate operational aggregate key.")
        history[key] = portions

    first_complete = issue_date
    while first_complete > date.min:
        previous = first_complete - ONE_DAY
        if not all((previous, *series) in history for series in SERIES):
            break
        first_complete = previous
    if (issue_date - first_complete).days < MIN_HISTORY_DAYS:
        raise ValueError("At least 84 consecutive complete days are required before issuance.")
    return {key: portions for key, portions in history.items() if key[0] >= first_complete}


def features(key: SeriesKey, history: History) -> tuple[int, ...]:
    day, session, dorm = key
    return (
        *(int(day.weekday() == weekday) for weekday in range(7)),
        *(int(session == category) for category in SESSIONS),
        *(int(dorm == category) for category in DORMS),
        history[day - ONE_DAY, session, dorm],
        history[day - ONE_WEEK, session, dorm],
    )


def fit_lightgbm(history: History) -> lgb.Booster:
    first_feature_date = min(key[0] for key in history) + ONE_WEEK
    keys = sorted(key for key in history if key[0] >= first_feature_date)
    dataset = lgb.Dataset(
        np.asarray([features(key, history) for key in keys]),
        label=np.asarray([history[key] for key in keys]),
    )
    return lgb.train(LIGHTGBM_PARAMS, dataset, num_boost_round=BOOST_ROUNDS)


def forecast_at(origin: date, observed: History, model: lgb.Booster | None, *, synthetic: bool, horizon: int = HORIZON) -> History:
    """Before building any lag, remove all observations from the horizon and beyond."""
    history = {key: count for key, count in observed.items() if key[0] < origin}
    predictions: History = {}
    for offset in range(horizon):
        day = origin + timedelta(days=offset)
        keys = [(day, *series) for series in SERIES]
        if synthetic and day.weekday() == 6:
            counts = [0] * len(keys)
        elif model is None:
            counts = [history[day - ONE_WEEK, session, dorm] for _, session, dorm in keys]
        else:
            estimates = model.predict(np.asarray([features(key, history) for key in keys]), num_threads=1)
            counts = [max(0, round(float(estimate))) for estimate in estimates]
        daily_predictions = dict(zip(keys, counts, strict=True))
        history.update(daily_predictions)
        predictions.update(daily_predictions)
    return predictions


def score(predictions: History, actuals: History) -> dict:
    errors = [abs(predicted - actuals[key]) for key, predicted in predictions.items()]
    percentage_errors = [
        100 * error / actuals[key] for key, error in zip(predictions, errors, strict=True) if actuals[key] > 0
    ]
    return {
        "mae": mean(errors) if errors else None,
        "rmse": sqrt(mean(error ** 2 for error in errors)) if errors else None,
        "mape_percent": mean(percentage_errors) if percentage_errors else None,
        "actual_count": len(errors),
        "mape_excluded_zero_count": len(errors) - len(percentage_errors),
    }


def backtest(history: History, *, synthetic: bool) -> dict:
    first_day = min(key[0] for key in history)
    last_day = max(key[0] for key in history)
    validation_origin = last_day - timedelta(days=2 * HORIZON - 1)
    holdout_origin = validation_origin + timedelta(days=HORIZON)
    training = {key: portions for key, portions in history.items() if key[0] < validation_origin}
    models = {NAIVE: None, LIGHTGBM: fit_lightgbm(training)}
    report = {
        "training_start": first_day.isoformat(),
        "training_end": (validation_origin - ONE_DAY).isoformat(),
    }
    for split, origin in (("validation", validation_origin), ("holdout", holdout_origin)):
        by_model = {}
        for name, model in models.items():
            predictions = forecast_at(origin, history, model, synthetic=synthetic)
            week_one = {key: count for key, count in predictions.items() if key[0] < origin + ONE_WEEK}
            week_two = {key: count for key, count in predictions.items() if key[0] >= origin + ONE_WEEK}
            by_model[name] = {
                "total": score(predictions, history),
                "week_one": score(week_one, history),
                "week_two": score(week_two, history),
            }
        report[split] = {"origin": origin.isoformat(), "models": by_model}
        if split == "validation":
            report["winner"] = min(by_model, key=lambda name: (by_model[name]["total"]["mae"], name != NAIVE))
    return report


def issue_forecast(history: History, issue_date: date, *, synthetic: bool, cycle_end: date | None = None) -> dict:
    training_end = max(key[0] for key in history)
    training_start = min(key[0] for key in history)
    training_origin = training_end + ONE_DAY
    end = cycle_end if cycle_end is not None else issue_date + timedelta(days=HORIZON - 1)
    duration = (end - issue_date).days + 1
    if not 1 <= duration <= HORIZON:
        raise ValueError("Forecast interval must contain 1 to 14 days.")
    if synthetic and issue_date < training_origin:
        raise ValueError("Issue date must be after synthetic history.")
    if not synthetic and issue_date != training_origin:
        raise ValueError("Operational history must end on the day before issuance.")

    comparison = backtest(history, synthetic=synthetic)
    name = comparison["winner"]
    model = fit_lightgbm(history) if name == LIGHTGBM else None
    source = "synthetic" if synthetic else "operational"
    version_material = [
        "namirins-fortnightly-v2", source, name, LIGHTGBM_PARAMS, BOOST_ROUNDS,
        [(day.isoformat(), session, dorm, history[day, session, dorm]) for day, session, dorm in sorted(history)],
        model.model_to_string() if model is not None else None,
    ]
    version = hashlib.sha256(json.dumps(version_material, ensure_ascii=False).encode("utf-8")).hexdigest()
    # Synthetic histories end on a Sunday. Generate intervening weekdays recursively
    # before selecting the part of the template aligned with the real issue weekday.
    weekday_offset = (issue_date.weekday() - training_origin.weekday()) % 7 if synthetic else 0
    template_origin = training_origin + timedelta(days=weekday_offset)
    template_horizon = duration + weekday_offset
    if template_horizon == HORIZON:
        predictions = forecast_at(training_origin, history, model, synthetic=synthetic)
    else:
        predictions = forecast_at(training_origin, history, model, synthetic=synthetic, horizon=template_horizon)
    expected_keys = {
        (training_origin + timedelta(days=offset), *series)
        for offset, series in product(range(template_horizon), SERIES)
    }
    if predictions.keys() != expected_keys or any(
        type(count) is not int or count < 0 for count in predictions.values()
    ):
        raise ValueError(f"Forecast must contain {len(expected_keys)} unique nonnegative integer predictions.")
    date_offset = issue_date - template_origin
    return {
        "issue_date": issue_date.isoformat(),
        "source": source,
        "model_name": name,
        "model_version": version,
        "training_start": training_start.isoformat(),
        "training_end": training_end.isoformat(),
        "comparison": comparison,
        "predictions": [
            {
                "forecast_date": (day + date_offset).isoformat(), "session": session,
                "dorm_cluster": dorm, "predicted_portions": count,
            }
            for (day, session, dorm), count in predictions.items() if day >= template_origin
        ],
    }


def issue_job(payload: object) -> dict:
    fields = {"job_id", "trigger", "cycle_start", "cycle_end", "origin", "source", "history"}
    if not isinstance(payload, dict) or payload.keys() != fields:
        raise ValueError("Forecast job must match the handoff contract.")
    if not isinstance(payload["job_id"], str) or not payload["job_id"]:
        raise ValueError("Job ID is required.")
    if payload["trigger"] not in ("automatic", "manual") or payload["source"] not in ("synthetic", "operational"):
        raise ValueError("Invalid forecast job trigger or source.")
    start, end, origin = map(parse_date, (payload["cycle_start"], payload["cycle_end"], payload["origin"]))
    if start.weekday() != 0 or end != start + timedelta(days=HORIZON - 1) or not start <= origin <= end:
        raise ValueError("Invalid fortnightly cycle or origin.")
    if payload["trigger"] == "automatic" and origin != start:
        raise ValueError("Automatic forecast origin must match the cycle start.")
    synthetic = payload["source"] == "synthetic"
    if synthetic and payload["history"] != []:
        raise ValueError("Synthetic forecast must not contain operational history.")
    history = read_synthetic_history() if synthetic else read_operational_history(payload["history"], origin)
    return {"job_id": payload["job_id"], **issue_forecast(history, origin, synthetic=synthetic, cycle_end=end)}


def evaluate_edition(predictions: History, actuals: History, cycle_start: date) -> dict:
    """Evaluate only published keys; an incomplete vintage must remain pending."""
    end = cycle_start + timedelta(days=HORIZON - 1)
    if not predictions or any(key[0] < cycle_start or key[0] > end or key[1:] not in SERIES for key in predictions):
        raise ValueError("Invalid published prediction keys.")
    if any(type(value) is not int or value < 0 for value in (*predictions.values(), *actuals.values())):
        raise ValueError("Portions must be nonnegative integers.")
    available = predictions.keys() & actuals.keys()
    if len(available) != len(predictions):
        return {"status": "pending", "available_count": len(available), "expected_count": len(predictions)}
    groups = {
        "total": predictions,
        "week_one": {key: value for key, value in predictions.items() if key[0] < cycle_start + ONE_WEEK},
        "week_two": {key: value for key, value in predictions.items() if key[0] >= cycle_start + ONE_WEEK},
    }
    return {"status": "ready", **{period: score(points, actuals) for period, points in groups.items()}}


def evaluate_job(payload: object) -> dict:
    if not isinstance(payload, dict) or payload.keys() != {"cycle_start", "predictions", "actuals"}:
        raise ValueError("Invalid evaluation payload.")
    def parse_points(rows, value_field, date_field):
        if not isinstance(rows, list):
            raise ValueError("Evaluation rows must be arrays.")
        result = {}
        for row in rows:
            if not isinstance(row, dict) or row.keys() != {date_field, "session", "dorm_cluster", value_field}:
                raise ValueError("Invalid evaluation row.")
            key = (parse_date(row[date_field]), row["session"], row["dorm_cluster"])
            if key in result or key[1:] not in SERIES:
                raise ValueError("Invalid or duplicate evaluation key.")
            result[key] = row[value_field]
        return result
    return evaluate_edition(
        parse_points(payload["predictions"], "predicted_portions", "forecast_date"),
        parse_points(payload["actuals"], "portions", "service_date"),
        parse_date(payload["cycle_start"]),
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("backtest", help="Report the fixed synthetic comparison as JSON.")
    commands.add_parser("issue", help="Read the FS forecast job JSON from stdin.")
    commands.add_parser("evaluate", help="Read published predictions and actuals from stdin.")
    for source in ("synthetic", "operational"):
        command = commands.add_parser(source, help=f"Issue a forecast using {source} history.")
        command.add_argument("--issue-date", required=True, help="Forecast start date in Asia/Jakarta, YYYY-MM-DD.")
    args = parser.parse_args()

    try:
        if args.command == "backtest":
            output = {"source": "synthetic", **backtest(read_synthetic_history(), synthetic=True)}
        elif args.command == "issue":
            output = issue_job(json.load(sys.stdin))
        elif args.command == "evaluate":
            output = evaluate_job(json.load(sys.stdin))
        else:
            issue_date = parse_date(args.issue_date)
            synthetic = args.command == "synthetic"
            history = read_synthetic_history() if synthetic else read_operational_history(json.load(sys.stdin), issue_date)
            output = issue_forecast(history, issue_date, synthetic=synthetic)
    except json.JSONDecodeError:
        print("Invalid JSON input.", file=sys.stderr)
        return 2
    except (KeyError, OSError, OverflowError):
        print("Forecast history could not be read or the date is out of range.", file=sys.stderr)
        return 2
    except ValueError as error:
        print(error, file=sys.stderr)
        return 2
    except lgb.basic.LightGBMError:
        print("Forecast model execution failed.", file=sys.stderr)
        return 1

    print(json.dumps(output, ensure_ascii=False, allow_nan=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
