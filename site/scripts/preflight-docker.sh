#!/usr/bin/env bash
# Preflight for the Swords to Silenced site, run entirely in local Docker containers.
# No GitHub Actions are involved. Requires a running local Docker daemon.
#
#   bash site/scripts/preflight-docker.sh            # checks only
#   SHOT_DIR=/abs/path bash site/scripts/preflight-docker.sh   # also saves screenshots there
set -euo pipefail

SITE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_IMAGE="${NODE_IMAGE:-node:22-alpine}"
# workerd (the Pages runtime) ships glibc binaries, so the dev server needs a Debian-based image.
SERVER_IMAGE="${SERVER_IMAGE:-node:22-bookworm-slim}"
PW_IMAGE="${PW_IMAGE:-mcr.microsoft.com/playwright:v1.55.0-noble}"
RUN_ID="sts-preflight-$$"
SERVER="${RUN_ID}-pages"
PORT="${PORT:-8788}"
BASE="http://127.0.0.1:${PORT}"
OUT_DIR="${SHOT_DIR:-}"

# Containers use host networking so they can reach the sandbox egress proxy
# (127.0.0.1) and the Pages dev server on the loopback address.
# The sandbox CA is mounted and trusted so npm/npx can reach the registry.
CA_BUNDLE="${CA_BUNDLE:-/root/.ccr/ca-bundle.crt}"
COMMON_ARGS=(--network host -e "NO_PROXY=localhost,127.0.0.1" -e "no_proxy=localhost,127.0.0.1")
[ -n "${HTTPS_PROXY:-}" ] && COMMON_ARGS+=(-e "HTTPS_PROXY=$HTTPS_PROXY" -e "https_proxy=$HTTPS_PROXY")
[ -n "${HTTP_PROXY:-}" ] && COMMON_ARGS+=(-e "HTTP_PROXY=$HTTP_PROXY" -e "http_proxy=$HTTP_PROXY")
if [ -f "$CA_BUNDLE" ]; then
  COMMON_ARGS+=(-v "$CA_BUNDLE:/etc/ca-bundle.crt:ro" -e "NODE_EXTRA_CA_CERTS=/etc/ca-bundle.crt" -e "SSL_CERT_FILE=/etc/ca-bundle.crt" -e "NODE_USE_ENV_PROXY=1")
fi

cleanup() {
  docker rm -f "$SERVER" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "== 1/3 static checks (container: $NODE_IMAGE)"
docker run --rm "${COMMON_ARGS[@]}" \
  -v "$SITE_DIR:/app:ro" -w /app \
  "$NODE_IMAGE" node scripts/check-static.mjs

echo "== 2/3 start Pages dev server (wrangler pages dev) in container"
docker run -d --name "$SERVER" "${COMMON_ARGS[@]}" \
  -v "$SITE_DIR:/app:ro" -w /app \
  -e CI=1 -e WRANGLER_SEND_METRICS=false -e npm_config_update_notifier=false \
  "$SERVER_IMAGE" sh -c "cp -r /app /work && cd /work && npx --yes wrangler@4 pages dev --ip 127.0.0.1 --port $PORT --log-level warn" >/dev/null

echo "   waiting for server..."
ready=0
for _ in $(seq 1 90); do
  if curl -fsS -o /dev/null "$BASE/" 2>/dev/null; then
    ready=1
    break
  fi
  sleep 2
done
if [ "$ready" -ne 1 ]; then
  echo "server did not become ready; logs:" >&2
  docker logs "$SERVER" >&2 || true
  exit 1
fi

echo "== 3/3 browser smoke test (container: $PW_IMAGE)"
mount_out=()
if [ -n "$OUT_DIR" ]; then
  mkdir -p "$OUT_DIR"
  mount_out=(-v "$OUT_DIR:/out" -e SHOT_DIR=/out)
fi
docker run --rm "${COMMON_ARGS[@]}" \
  -v "$SITE_DIR/scripts:/src:ro" \
  -e BASE_URL="$BASE" \
  "${mount_out[@]}" \
  "$PW_IMAGE" sh -c 'mkdir -p /tmp/pw && cp /src/e2e.mjs /tmp/pw/ && cd /tmp/pw && npm i --silent playwright@1.55.0 >/dev/null 2>&1 && node e2e.mjs'

echo "preflight passed"
