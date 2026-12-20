#!/usr/bin/env bash
# Installed as root in /opt/namirims/rollout. No Docker socket in app containers.
set -Eeuo pipefail
cd /opt/namirims/rollout
exec 9>lock
flock -n 9 || exit 0
domain=namirims.raftfeed.dev
registry=ghcr.io/gimigkk/namirims
route=/data/coolify/proxy/dynamic/namirims.yaml
previous=$(cat active 2>/dev/null || true)
slot=blue
if [[ $previous == blue ]]; then slot=green; fi

pull() { docker pull -q "$1" >/dev/null; }
label() { docker image inspect -f "{{index .Config.Labels \"$1\"}}" "$web"; }
case ${1:-} in
  --bootstrap)
    rev=${2:?commit required}
    web=$registry-web:$rev
    api=$registry-api:$rev
    pull "$web"
    ;;
  --rollback)
    # Suspend automatic promotion until an operator clears the hold.
    read -r rev web api < "$slot.release"
    touch hold
    ;;
  '')
    [[ ! -e hold ]] || exit 0
    web=$registry-web:production
    pull "$web"
    rev=$(label org.opencontainers.image.revision)
    digest=$(label dev.raftfeed.namirims.api)
    [[ $digest =~ ^sha256:[0-9a-f]{64}$ ]]
    api=$registry-api@$digest
    ;;
  *) exit 2 ;;
esac
[[ $rev =~ ^[0-9a-f]{40}$ ]]
if [[ -n $previous ]]; then
  [[ $previous == blue || $previous == green ]]
  read -r current _ < "$previous.release"
  if [[ $rev == "$current" ]]; then exit 0; fi
fi
web=$(docker image inspect -f '{{.Id}}' "$web")
if [[ ${1:-} != --rollback ]]; then pull "$api"; fi
api=$(docker image inspect -f '{{.Id}}' "$api")
echo "Staging $rev on $slot"
app=namirims-$slot-api
site=namirims-$slot-web
private=namirims-private
origin=(curl -fsS --max-time 5 --resolve "$domain:443:127.0.0.1")
healthy() {
  [[ $(docker inspect -f '{{.State.Health.Status}}' "$1") == healthy ]]
}
wait_ready() {
  for i in {1..40}; do
    if healthy "$1"; then return 0; fi
    sleep 2
  done
  echo "$1 failed readiness" >&2
  return 1
}
publish() {
  # Atomic rename inside the directory watched by Coolify's Traefik.
  install -m 644 "$1/route.yaml" "$route.tmp" && mv -f "$route.tmp" "$route"
}
private_switch() {
  cp "$1/private.caddy" private/Caddyfile &&
    docker exec "$private" caddy reload --config /etc/caddy/Caddyfile >/dev/null
}
probe() {
  "${origin[@]}" -D - -o /dev/null "https://$domain/" | tr -d '\r' | grep -iqx "x-namirims-release: $1" &&
    "${origin[@]}" "https://$domain/api/v1/health" | jq -e '.status=="ok"' >/dev/null
}
switching=false
cleanup() {
  if $switching; then
    echo 'Reverting traffic' >&2
    if [[ -n $previous ]]; then
      publish "$previous" || return 1
      private_switch "$previous" || return 1
      sleep 5
      probe "$(cut -d' ' -f1 "$previous.release")" || return 1
    else
      rm -f "$route"
      docker rm -f "$private" >/dev/null || true
      sleep 5
    fi
  fi
  docker stop -t 15 "$site" "$app" >/dev/null 2>&1 || true
}
mkdir -p "$slot" private
docker rm -f "$site" "$app" >/dev/null 2>&1 || true
trap cleanup EXIT
trap 'exit 1' TERM INT
run=(docker run --network namirims-net --env-file api.env --memory 1g)
if [[ ${1:-} != --rollback ]]; then
  "${run[@]}" --rm "$api" node src/db/ensure-schema.js
fi
"${run[@]}" -d --restart unless-stopped --name "$app" \
  --health-interval 5s --health-timeout 4s --health-retries 3 \
  --health-cmd "node -e \"fetch('http://127.0.0.1:4000/api/v1/health').then(r=>process.exit(r.ok?0:1))\"" "$api" >/dev/null
wait_ready "$app"
docker create --name "$site" --network namirims-net --restart unless-stopped --memory 128m \
  --health-interval 5s --health-timeout 4s --health-retries 3 \
  --health-cmd 'wget -qO- http://127.0.0.1/api/v1/health' "$web" >/dev/null
docker network connect coolify "$site"
docker cp "$site:/etc/caddy/Caddyfile" "$slot/Caddyfile"
grep -q 'reverse_proxy fs-api:4000' "$slot/Caddyfile"
sed -i "s/reverse_proxy fs-api:4000/reverse_proxy $app:4000/" "$slot/Caddyfile"
docker cp "$slot/Caddyfile" "$site:/etc/caddy/Caddyfile"
# Keep the last build's assets reachable for clients with old HTML.
docker cp "$site:/srv/assets/." - > "$slot/assets.tar"
if [[ -n $previous ]]; then
  docker cp - "$site:/srv/assets/" < "$previous/assets.tar"
fi
docker start "$site" >/dev/null
wait_ready "$site"
for page in / /order /admin; do
  docker exec "$site" wget -qO- "http://127.0.0.1$page" | grep -Eo '/assets/[A-Za-z0-9_.-]+\.(js|css)' |
    sort -u | while read -r asset; do docker exec "$site" wget -qO /dev/null "http://127.0.0.1$asset"; done
done
echo ":4000 {
  reverse_proxy $app:4000
}" > "$slot/private.caddy"
cat > "$slot/route.yaml" <<EOF
http:
  routers:
    namirims-live:
      rule: Host(\`$domain\`)
      priority: 1000
      entryPoints: [https]
      tls: {certResolver: letsencrypt}
      middlewares: [namirims-release]
      service: namirims-live
    namirims-redirect:
      rule: Host(\`$domain\`)
      priority: 1000
      entryPoints: [http]
      middlewares: [namirims-redirect]
      service: namirims-live
  middlewares:
    namirims-redirect:
      redirectScheme: {scheme: https, permanent: true}
    namirims-release:
      headers:
        customResponseHeaders: {X-Namirims-Release: "$rev"}
  services:
    namirims-live:
      loadBalancer:
        servers:
          - url: http://$site:80
EOF
switching=true
if [[ -z $previous ]]; then
  cp "$slot/private.caddy" private/Caddyfile
  docker run -d --name "$private" --network namirims-net --network-alias fs-api \
    --restart unless-stopped --memory 64m -v "$PWD/private:/etc/caddy:ro" "$web" >/dev/null
else
  private_switch "$slot"
fi
for i in {1..10}; do
  if docker exec "$private" wget -qO- http://127.0.0.1:4000/api/v1/health | jq -e '.status=="ok"' >/dev/null; then break; fi
  sleep 1
done
docker exec "$private" wget -qO- http://127.0.0.1:4000/api/v1/health | jq -e '.status=="ok"' >/dev/null
publish "$slot"
for i in {1..15}; do
  sleep 2
  if probe "$rev"; then break; fi
done
for i in {1..5}; do
  probe "$rev"
  healthy "$app"
  healthy "$site"
  sleep 2
done
echo "$rev $web $api" > "$slot.release"
echo "$slot" > active.tmp
mv active.tmp active
trap - EXIT
echo "Serving $rev on $slot"
if [[ -n $previous ]]; then
  docker stop -t 15 "namirims-$previous-web" "namirims-$previous-api"
fi
