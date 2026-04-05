#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
node server.js > /tmp/health-ingest.log 2>&1 &
pid=$!
trap 'kill $pid 2>/dev/null || true' EXIT
sleep 1
curl -fsS http://127.0.0.1:8787/healthz
curl -fsS -X POST http://127.0.0.1:8787/ingest/metrics \
  -H 'content-type: application/json' \
  -H "x-api-key: ${HEALTH_INGEST_TOKEN:-test-token}" \
  -d '{"test":true}'
echo
