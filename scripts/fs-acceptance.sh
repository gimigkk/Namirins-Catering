#!/usr/bin/env bash
set -euo pipefail

base=${1:-}
base=${base%/}
if [[ ! $base =~ ^https?://[^/]+$ || $# -ne 1 ]]; then
  echo "Usage: $0 https://your-host" >&2
  exit 2
fi
body=$(mktemp)
trap 'rm -f "$body"' EXIT

check() {
  local path=$1 expected=$2 predicate=${3:-} result status type
  result=$(curl -q -sS --max-time 15 -o "$body" -w '%{http_code} %{content_type}' "$base$path")
  status=${result%% *}
  type=${result#* }
  if [[ $status != "$expected" ]]; then
    echo "FAIL $path expected $expected, got $status" >&2
    exit 1
  fi
  if [[ $path == / ]]; then
    if [[ $type != text/html* ]] || ! grep -Eiq '<[^>]+id="root"' "$body"; then
      echo "FAIL / missing SPA HTML" >&2
      exit 1
    fi
  elif [[ -n $predicate ]]; then
    if [[ $type != application/json* ]] || ! jq -se "length == 1 and (.[0] | $predicate)" "$body" >/dev/null; then
      echo "FAIL $path unexpected JSON response" >&2
      exit 1
    fi
  fi
  echo "PASS $status $path"
}

check /api/v1/health 200 '.status == "ok"'
check /api/v1/packages 200 '.packages | type == "array"'
for path in auth/me student/dashboard admin/hitl admin/manifest; do
  check "/api/v1/$path" 401 '.error.code | type == "string"'
done
check /internal 404
check /internal/chat/turns 404
check / 200
