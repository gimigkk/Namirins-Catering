#!/usr/bin/env bash
# Read-only acceptance and synthetic monitoring check of a deployed origin. Creates and changes nothing.
set -euo pipefail

usage() {
  echo "Usage: $0 [--with-ae] [--expect-release SHA] [--max-ms N] [--json] https://your-host" >&2
  exit 2
}
base='' with_ae=false release='' max_ms=3000 json=false
while (($#)); do
  case $1 in
    --with-ae) with_ae=true ;;
    --json) json=true ;;
    --expect-release) release=${2:-}; [[ $release =~ ^[0-9a-f]{40}$ ]] || usage; shift ;;
    --max-ms) max_ms=${2:-}; [[ $max_ms =~ ^[1-9][0-9]*$ ]] || usage; shift ;;
    -*) usage ;;
    *) [[ -z $base ]] || usage; base=${1%/} ;;
  esac
  shift
done
[[ $base =~ ^https?://[^/]+$ ]] || usage

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
body=$work/body headers=$work/headers results=$work/results
: > "$results"
failures=0

record() { # name, ok, milliseconds, detail
  if ! $2; then failures=$((failures + 1)); fi
  jq -nc --arg name "$1" --argjson ok "$2" --argjson ms "$3" --arg detail "$4" '$ARGS.named' >> "$results"
  if ! $json; then
    if $2; then echo "PASS $1 (${3} ms)"; else echo "FAIL $1: $4" >&2; fi
  fi
}

# check PATH STATUS [json|html|text] [PREDICATE]: status, body and latency budget of one request.
check() {
  local path=$1 expected=$2 kind=${3:-} predicate=${4:-} result status seconds type ms ok=true detail=''
  : > "$body"; : > "$headers"
  # --path-as-is keeps //, .. and %-encoding exactly as an attacker would send them.
  result=$(curl -q -sS --path-as-is --max-time 15 -D "$headers" -o "$body" -w '%{http_code} %{time_total} %{content_type}' \
    "${curl_args[@]}" "$base$path" 2>"$work/error") || result='000 0 '
  read -r status seconds type <<< "$result"
  ms=$(awk -v s="$seconds" 'BEGIN { printf "%d", s * 1000 }')
  if [[ $status != "$expected" ]]; then
    ok=false; detail="expected $expected, got $status $(tr -d '\r\n' < "$work/error")"
  elif ((ms > max_ms)); then
    ok=false; detail="took $ms ms, budget $max_ms ms"
  elif [[ $kind == json ]] && { [[ $type != application/json* ]] || ! jq -se "length == 1 and (.[0] | $predicate)" "$body" >/dev/null 2>&1; }; then
    ok=false; detail="unexpected JSON response ($type)"
  elif [[ $kind == html ]] && { [[ $type != text/html* ]] || ! grep -Eiq "$predicate" "$body"; }; then
    ok=false; detail="missing expected HTML ($type)"
  fi
  record "$expected $path" "$ok" "$ms" "$detail"
}

# header NAME [EXACT VALUE] inspects the previous response; without a value the header must be absent.
header() {
  local value
  value=$(tr -d '\r' < "$headers" | awk -F': ' -v name="$1" 'tolower($1) == tolower(name) { sub(/^[^:]*: */, ""); print; exit }')
  if (($# == 1)); then
    if [[ -z $value ]]; then record "no $1 header" true 0 ''; else record "no $1 header" false 0 "found '$value'"; fi
  elif [[ $value == "$2" ]]; then
    record "$1 header" true 0 ''
  else
    record "$1 header" false 0 "expected '$2', got '$value'"
  fi
}

curl_args=()
check /api/v1/health 200 json '.status == "ok"'
check /api/v1/packages 200 json '.packages | type == "array"'
for path in auth/me student/dashboard admin/hitl admin/manifest admin/stream; do
  check "/api/v1/$path" 401 json '.error.code | type == "string"'
done
# The private API answers 401, so anything except 404 here means the edge leaks it.
for path in /internal /internal/ /internal/chat/turns /internal/hitl/ingest /INTERNAL/chat/turns /%69nternal/chat/turns \
  //internal/chat/turns /./internal/chat/turns /api/v1/../internal/chat/turns /api/v1/%2e%2e/internal/chat/turns; do
  check "$path" 404
done
check /order 200 html 'id="root"'
check /admin 200 html 'id="root"'
check / 200 html '<[^>]+id="root"'
header Strict-Transport-Security 'max-age=31536000; includeSubDomains'
header X-Content-Type-Options nosniff
header X-Frame-Options DENY
header Referrer-Policy strict-origin-when-cross-origin
header Permissions-Policy 'camera=(), microphone=(), geolocation=(), payment=()'
header Cross-Origin-Opener-Policy same-origin-allow-popups
header Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; img-src 'self' data: blob: https://*.googleusercontent.com; font-src 'self' data:; connect-src 'self' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
header X-Powered-By
# Cloudflare sets its own Server header; only the application's must be gone.
if ! grep -qi '^server: *cloudflare' "$headers"; then header Server; fi
if [[ -n $release ]]; then header X-Namirims-Release "$release"; fi

if $with_ae; then
  check /ai/docs 200 html 'swagger'
  check /ai/openapi.json 200 json '(.openapi | startswith("3.")) and (.paths | has("/v1/decision")) and (.paths | keys | all(startswith("/internal") | not))'
  curl_args=(-X POST -H 'Content-Type: application/json' -d '{}')
  check /ai/v1/decision 401
fi

if $json; then
  jq -s --arg base "$base" '{base: $base, ok: all(.ok), passed: map(select(.ok)) | length, failed: map(select(.ok | not)) | length,
    slowest_ms: (map(.ms) | max), checks: .}' "$results"
fi
((failures == 0)) || { $json || echo "$failures check(s) failed" >&2; exit 1; }
$json || echo "All $(wc -l < "$results" | tr -d ' ') checks passed"
