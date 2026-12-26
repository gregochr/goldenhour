#!/usr/bin/env bash
# Behavioural check of the two web images (frontend/Dockerfile, landing/Dockerfile): nginx runs unprivileged and
# the sites still work. Needs Docker; run from anywhere in the repo.
#
#   scripts/web-image-check.sh <old-nginx.conf>
#
# <old-nginx.conf> is the frontend config of the release in production. The frontend image and the bind-mounted
# nginx.conf move together on a deploy and on a rollback, so a half-done one can meet any pairing. All four are run:
#   old image  = nginx:alpine with the built files (the frontend image before it ran unprivileged: root master)
#   new image  = frontend/Dockerfile
#   old config = <old-nginx.conf>,  new config = ./nginx.conf
#
# SKIP_BUILD=1 reuses images already tagged web-check-frontend and web-check-landing.
set -euo pipefail

OLD_CONF="${1:?usage: web-image-check.sh <old-nginx.conf>}"
OLD_CONF="$(cd "$(dirname "$OLD_CONF")" && pwd)/$(basename "$OLD_CONF")"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NEW_CONF="$ROOT/nginx.conf"
BASE_IMAGE="nginx:alpine"
NEW_IMAGE="web-check-frontend"
LANDING_IMAGE="web-check-landing"
NET="web-check-net"
STUB="web-check-backend"
WEB="web-check-web"
PORT=18090
URL="http://127.0.0.1:$PORT"

WORK="$(mktemp -d)"
cleanup() {
  docker rm -f "$WEB" "$STUB" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

fail() {
  echo "FAIL: $*" >&2
  docker logs "$WEB" >&2 || true
  exit 1
}

wait_up() {
  local i
  for i in $(seq 1 20); do
    if curl -s -o /dev/null --max-time 2 "$URL/"; then
      return 0
    fi
    sleep 0.5
  done
  fail "nginx did not answer on $URL after $i tries"
}

# fetch <path> [curl args...]: the body lands in $WORK/body; anything but 200 fails.
fetch() {
  local path="$1" code
  shift
  code="$(curl -sS -o "$WORK/body" -w '%{http_code}' --max-time 10 "$@" "$URL$path")"
  [[ "$code" = "200" ]] || fail "$path answered $code"
}

# The user of the container's first process, nginx's master.
master_uid() {
  docker exec "$WEB" awk '/^Uid:/ { print $2 }' /proc/1/status
}

check_logs_redacted() {
  local i
  fetch "/verify?token=CANARY"
  for i in $(seq 1 20); do
    docker logs "$WEB" >"$WORK/out.log" 2>"$WORK/err.log"
    if grep -qF '"GET /verify HTTP/' "$WORK/out.log"; then
      break
    fi
    sleep 0.5
  done
  grep -qF '"GET /verify HTTP/' "$WORK/out.log" || fail "no redacted access log line in docker logs ($i tries)"
  ! grep -q CANARY "$WORK/out.log" || fail "a query string reached the access log"
}

# Nothing nginx complains about: no warning (the `user` directive one included), no permission failure.
check_logs_quiet() {
  docker logs "$WEB" >"$WORK/all.log" 2>&1
  if grep -Ei '\[(warn|error|crit|alert|emerg)\]|permission denied' "$WORK/all.log"; then
    fail "the container log carries the lines above"
  fi
}

check_unprivileged() {
  local uid
  uid="$(docker exec "$WEB" id -u)"
  [[ "$uid" != "0" ]] || fail "docker exec id -u is 0"
  uid="$(master_uid)"
  [[ "$uid" != "0" ]] || fail "nginx's master process is root"
}

# The sysctl each compose file states for its web service, so that deleting or breaking it shows here.
compose_sysctl() {
  grep -v '^[[:space:]]*#' "$1" \
    | grep -oE 'net\.ipv4\.ip_unprivileged_port_start=[0-9]+' | head -n 1 || true
}
SYSCTL="$(compose_sysctl "$ROOT/docker-compose.yml")"
LANDING_SYSCTL="$(compose_sysctl "$ROOT/landing/docker-compose.yml")"
if [[ -z "$SYSCTL" || -z "$LANDING_SYSCTL" ]]; then
  echo "FAIL: docker-compose.yml and landing/docker-compose.yml must state ip_unprivileged_port_start" >&2
  exit 1
fi

if [[ "${SKIP_BUILD:-}" != "1" ]]; then
  docker build -q -t "$NEW_IMAGE" "$ROOT/frontend" >/dev/null
  # Built from an owner-only copy, as a checkout made under umask 077 would be.
  cp -R "$ROOT/landing" "$WORK/landing"
  chmod -R go-rwx "$WORK/landing"
  docker build -q -t "$LANDING_IMAGE" "$WORK/landing" >/dev/null
fi

# The built files, for the old image. CI's mktemp directory is owner-only and the old workers are not root.
docker create --name "$WEB" "$NEW_IMAGE" >/dev/null
docker cp "$WEB:/usr/share/nginx/html" "$WORK/html"
docker rm "$WEB" >/dev/null
chmod 755 "$WORK"
ASSET="$(grep -oE '/assets/[^"]+\.js' "$WORK/html/index.html" | head -n 1)"
[[ -n "$ASSET" ]] || { echo "FAIL: index.html names no script under /assets/" >&2; exit 1; }

# A stand-in backend under the compose service name. /api/big is large enough that the proxy spills it to disk.
cat >"$WORK/stub.conf" <<'CONF'
events {}
http {
  client_max_body_size 2m;
  server {
    listen 8082;
    location /api/big { alias /srv/big; }
    location / { return 200 "stub-api $request_uri"; }
  }
}
CONF
head -c 1500000 /dev/urandom >"$WORK/big"
head -c 600000 /dev/urandom >"$WORK/upload"
chmod 644 "$WORK/stub.conf" "$WORK/big"
docker network create "$NET" >/dev/null
docker run -d --name "$STUB" --network "$NET" --network-alias goldenhour-backend \
  -v "$WORK/stub.conf:/etc/nginx/nginx.conf:ro" -v "$WORK/big:/srv/big:ro" "$BASE_IMAGE" >/dev/null

# frontend <label> <image> <conf> [docker run args...]
frontend() {
  local label="$1" image="$2" conf="$3" mounts=()
  shift 3
  [[ "$image" != "$BASE_IMAGE" ]] || mounts=(-v "$WORK/html:/usr/share/nginx/html:ro")
  echo "== frontend: $label"
  docker run -d --name "$WEB" --network "$NET" -p "127.0.0.1:$PORT:80" \
    -v "$conf:/etc/nginx/nginx.conf:ro" ${mounts[@]+"${mounts[@]}"} "$@" "$image" >/dev/null
  wait_up
  fetch /
  grep -q '<div id="root"' "$WORK/body" || fail "/ is not the app's shell"
  fetch "$ASSET"
  fetch /api/ping
  grep -q 'stub-api /api/ping' "$WORK/body" || fail "/api did not reach the backend"
  # Both make nginx write under /var/cache/nginx: a request body and a response too big for memory.
  fetch /api/upload --data-binary "@$WORK/upload"
  fetch /api/big --limit-rate 1M
  cmp -s "$WORK/body" "$WORK/big" || fail "the large proxied response differs"
  # An older release's config may predate log redaction.
  [[ "$conf" != "$NEW_CONF" ]] || check_logs_redacted
  docker logs "$WEB" >"$WORK/all.log" 2>&1
  ! grep -Ei '\[(crit|alert|emerg)\]|permission denied' "$WORK/all.log" || fail "the container log carries the lines above"
  # rollback.sh asks this of the running container.
  docker exec "$WEB" nginx -t >/dev/null 2>&1 || fail "docker exec nginx -t failed"
  # `restart: always` starts the same container again, stale pid file and all.
  docker restart "$WEB" >/dev/null
  wait_up
  fetch /
}

frontend "old image + old config" "$BASE_IMAGE" "$OLD_CONF"
docker rm -f "$WEB" >/dev/null
frontend "old image + new config" "$BASE_IMAGE" "$NEW_CONF"
docker rm -f "$WEB" >/dev/null
# New image without docker-compose.yml's sysctls line (an old compose file), then with it.
frontend "new image + old config" "$NEW_IMAGE" "$OLD_CONF"
check_unprivileged
check_logs_quiet
docker rm -f "$WEB" >/dev/null
frontend "new image + new config" "$NEW_IMAGE" "$NEW_CONF" --sysctl "$SYSCTL"
check_unprivileged
check_logs_quiet
docker rm -f "$WEB" >/dev/null

echo "== landing"
docker run -d --name "$WEB" -p "127.0.0.1:$PORT:80" --sysctl "$LANDING_SYSCTL" \
  "$LANDING_IMAGE" >/dev/null
wait_up
check_unprivileged
fetch /
fetch /photocast.css
fetch /guide/
fetch /guide/map.html
check_logs_redacted
check_logs_quiet
docker rm -f "$WEB" >/dev/null

# The access-log canary, against the images as built.
sed 's/goldenhour-backend:8082/127.0.0.1:8082/g' "$NEW_CONF" >"$WORK/canary.conf"
chmod 644 "$WORK/canary.conf"
CANARY_IMAGE="$NEW_IMAGE" "$ROOT/scripts/nginx-log-canary.sh" "$WORK/canary.conf" api "$PORT"
CANARY_IMAGE="$LANDING_IMAGE" "$ROOT/scripts/nginx-log-canary.sh" \
  "$ROOT/landing/nginx.conf" static "$PORT" "$ROOT/landing/security-headers.conf"

echo "OK: both web images run unprivileged, and all four frontend pairs start and serve"
