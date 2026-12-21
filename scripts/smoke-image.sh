#!/usr/bin/env bash
set -euo pipefail

image="${1:?usage: smoke-image.sh <image>}"
name="tvtrack-smoke-$$"

cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker run -d --name "$name" \
  -e TMDB_API_KEY=test \
  -e JELLYFIN_URL=http://127.0.0.1:1 \
  -e SESSION_SECRET=test \
  "$image" >/dev/null

ready=0
for _ in $(seq 1 30); do
  if docker exec "$name" node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done
if [ "$ready" -ne 1 ]; then
  docker logs "$name" >&2
  echo "tvtrack container did not become healthy" >&2
  exit 1
fi

docker exec "$name" node -e "Promise.all([fetch('http://127.0.0.1:3000/health').then(r=>r.json()), fetch('http://127.0.0.1:3000/').then(r=>r.text())]).then(([health, html]) => { if (health.ok !== true || !html.includes('id=\"app\"')) process.exit(1); })"
if [ "$(docker exec "$name" id -u)" != "1000" ]; then
  echo "tvtrack container is not running as uid 1000" >&2
  exit 1
fi
echo "smoke OK: $image"
