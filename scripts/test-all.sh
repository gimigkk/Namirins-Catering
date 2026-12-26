#!/usr/bin/env bash
# Single entry point for every verification suite, used by developers and by .github/workflows/ci.yml.
set -euo pipefail
cd "$(dirname "$0")/.."

usage() {
  cat >&2 <<'TEXT'
Usage: scripts/test-all.sh SUITE...
  unit         frontend + backend + ae + ds
  integration  real fs-api, ae-api, Caddy and PostgreSQL with stubbed WhatsApp, model and LLM
  e2e          Playwright on the production bundle (375, 768 and 1440 px)
  security     dependency audits, secret scan, authorisation and injection suites
  dr           backup, restore and serve drill
  load         latency, SSE fan-out and webhook soak against explicit limits
  images       build the production images and run the acceptance script against them (Docker)
  all          everything above except images
Set DATABASE_URL to a disposable PostgreSQL 16 server (CREATEDB). Without it, Docker starts a temporary one.
AE_PYTHON selects the Python that has ae/requirements-dev.txt and ds/requirements-dev.txt installed.
TEXT
  exit 2
}
(($#)) || usage

python=${AE_PYTHON:-python3}
compose=(docker compose -f docker-compose.test.yml)
started_compose=false
summary=()
cleanup() { if $started_compose; then "${compose[@]}" --profile images down -v --remove-orphans >/dev/null 2>&1 || true; fi; }
trap cleanup EXIT

database() {
  if [[ -z ${DATABASE_URL:-} ]]; then
    started_compose=true
    "${compose[@]}" up -d --wait postgres
    DATABASE_URL="postgresql://namirims:ci-test-password@$("${compose[@]}" port postgres 5432)/namirims"
    export DATABASE_URL
  fi
}
bundle() { [[ -f fs/frontend/dist/index.html ]] || npm run build --prefix fs/frontend; }

frontend() { npm test --prefix fs/frontend; }
backend() {
  database
  npm run lint --prefix fs/backend
  npm run test:coverage --prefix fs/backend
}
ae() { "$python" -m pytest ae/tests --cov=ae/app --cov-branch --cov-report=term-missing:skip-covered --cov-fail-under=90; }
ds() { database; "$python" -m pytest ds/tests; }
integration() { database; bundle; node --test --test-concurrency=1 --test-reporter=spec tests/integration/*.test.mjs; }
e2e() { database; bundle; (cd fs/frontend && npx playwright test --project=mobile); }
security() {
  (cd fs/backend && npm audit --audit-level=high)
  (cd fs/frontend && npm audit --audit-level=high)
  # No fixed LightGBM exists. The flaw needs a hostile model file, and tests/security/static.test.mjs keeps us from loading any.
  "$python" -m pip_audit --progress-spinner off --ignore-vuln CVE-2026-92786 -r ae/requirements.txt -r ds/forecasting/requirements.txt
  if command -v gitleaks >/dev/null; then gitleaks git --no-banner --redact .
  elif [[ -z ${CI:-} ]]; then echo 'NOT RUN: gitleaks is not installed (CI runs it in a container)' >&2; fi
  database; bundle
  node --test --test-concurrency=1 --test-reporter=spec tests/security/*.test.mjs
}
dr() { database; tests/dr/test-backup-restore.sh; }
load() { database; bundle; node tests/load/run.mjs; }
images() {
  "${compose[@]}" --profile images up -d --build --wait
  "${compose[@]}" exec -T fs-api sh -c '[ "$(id -u)" != 0 ]' || { echo 'fs-api runs as root' >&2; return 1; }
  "${compose[@]}" exec -T ae-api sh -c '[ "$(id -u)" != 0 ]' || { echo 'ae-api runs as root' >&2; return 1; }
  # The forecast worker uses its own pinned virtualenv, which only exists inside this image.
  "${compose[@]}" exec -T fs-api /opt/ds-venv/bin/python -m ds.forecasting.runner backtest >/dev/null
  scripts/fs-acceptance.sh --with-ae "http://$("${compose[@]}" port caddy 80)"
}

run() {
  local started=$SECONDS
  echo "=== $1"
  # Not `if ("$1")`: bash ignores set -e inside a condition, which would hide a failed first step.
  local status=0 result=PASS
  set +e; (set -e; "$1"); status=$?; set -e
  ((status == 0)) || result=FAIL
  summary+=("$result $1 $((SECONDS - started))s")
}
suites=()
for argument in "$@"; do
  case $argument in
    unit) suites+=(frontend backend ae ds) ;;
    all) suites+=(frontend backend ae ds integration e2e security dr load) ;;
    frontend | backend | ae | ds | integration | e2e | security | dr | load | images) suites+=("$argument") ;;
    *) usage ;;
  esac
done
for suite in "${suites[@]}"; do case $suite in frontend | ae | images) ;; *) database; break ;; esac; done
# Each suite runs in a subshell, so what the cleanup needs to know is set out here.
for suite in "${suites[@]}"; do
  [[ $suite != images ]] || started_compose=true
  run "$suite"
done
printf '\n%s\n' "${summary[@]}"
[[ ${summary[*]} != *FAIL* ]]
