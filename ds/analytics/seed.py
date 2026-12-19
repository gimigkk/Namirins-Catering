"""Generate the historical, labeled seed for the migrated analytics schema."""

EDITION = "00000000-0000-4000-8000-000000000001"
JOB = "00000000-0000-4000-8000-000000000002"


def sql_text(value):
    return "'" + str(value).replace("'", "''") + "'"


def render_seed(forecast, daily_metrics, winner, reference_date):
    dates = sorted({key[0] for key in forecast})
    first, last = dates[0], dates[-1]
    training_start = min(row["metric_date"] for row in daily_metrics)
    forecast_values = ",\n".join(
        f"  (DATE '{day}', {sql_text(session)}, {sql_text(dorm)}, {count})"
        for (day, session, dorm), count in sorted(forecast.items())
    )
    skip_values = ",\n".join(
        f"  (DATE '{row['metric_date']}', {sql_text(row['dorm_cluster'])}, {sql_text(row['session'])}, "
        f"{row['scheduled_count']}, {row['skipped_count']}, "
        f"{row['skip_rate'] if row['scheduled_count'] else 'NULL'}, 'synthetic')"
        for row in daily_metrics
    )
    return f"""-- DS-02 | SIMULASI | Dibuat dari Notebook 02 dan CSV sintetis.
-- Referensi {reference_date} WIB | Forecast historis {first} s.d. {last} WIB.

BEGIN;

WITH new_job AS (
  INSERT INTO ds_forecast_jobs (id, request_key, cycle_start, cycle_end, origin, trigger, source, status, finished_at)
  SELECT '{JOB}', 'historical-seed-2026-12-07', DATE '{first}', DATE '{last}', DATE '{first}', 'seed', 'synthetic', 'SUCCEEDED', NOW()
  WHERE NOT EXISTS (SELECT 1 FROM ds_forecast_editions)
  ON CONFLICT (request_key) DO NOTHING RETURNING id
)
INSERT INTO ds_forecast_editions (id, job_id, cycle_start, cycle_end, origin, published_at, source, source_reason, model_name, model_version, training_start, training_end, expected_slots, published_slots)
SELECT '{EDITION}', id, DATE '{first}', DATE '{last}', DATE '{first}', NOW(), 'synthetic', 'historical_seed', {sql_text(winner)}, 'historical-seed-2026-12-07', DATE '{training_start}', DATE '{reference_date}', {len(forecast)}, {len(forecast)} FROM new_job;

INSERT INTO ds_demand_forecasts (edition_id, forecast_date, session, dorm_cluster, predicted_portions, ci_lower, ci_upper)
SELECT '{EDITION}', v.forecast_date, v.session, v.dorm_cluster, v.predicted_portions, NULL, NULL
FROM (VALUES
{forecast_values}
) AS v(forecast_date, session, dorm_cluster, predicted_portions)
WHERE EXISTS (SELECT 1 FROM ds_forecast_editions WHERE id = '{EDITION}')
ON CONFLICT (edition_id, forecast_date, session, dorm_cluster) DO NOTHING;

INSERT INTO ds_skip_metrics (metric_date, dorm_cluster, session, scheduled_count, skipped_count, skip_rate, source) VALUES
{skip_values}
ON CONFLICT (source, metric_date, session, dorm_cluster) DO NOTHING;

COMMIT;
"""
