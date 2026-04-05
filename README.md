# health-ingest

Small self-hosted HTTPS-friendly ingest service for Apple Health exports (for example, from Health Auto Export).

## Features
- tiny Node.js server, no framework circus
- accepts JSON payloads from iOS export apps
- auth via `X-API-Key` or optional Bearer token
- stores raw payloads on disk
- append-only NDJSON event log
- Docker + Compose ready
- easy to put behind Caddy for HTTPS

## Endpoints
- `GET /healthz` — liveness check
- `POST /ingest/metrics` — receive health metrics
- `POST /ingest/workouts` — receive workouts
- `POST /ingest/generic` — catch-all endpoint

## Auth
Provide either:
- `X-API-Key: <token>`
- or `Authorization: Bearer <token>` when `ALLOW_BEARER=1`

## Quick start
### Local
```bash
cp .env.example .env
# set HEALTH_INGEST_TOKEN in .env
node server.js
```

### Docker Compose
```bash
cp .env.example .env
# set HEALTH_INGEST_TOKEN in .env
mkdir -p data
docker compose up -d --build
```

## Storage layout
Raw request bodies are stored under:
- `data/raw/YYYY/MM/DD/<kind>/...json`

Append-only event index:
- `data/events.ndjson`

## Reverse proxy
Recommended: bind the app to `127.0.0.1` and expose it through Caddy/Nginx.

Example Caddy:
```caddyfile
health.example.com {
    encode gzip zstd
    reverse_proxy 127.0.0.1:8787
}
```

## Recommended iOS export settings
- Format: JSON
- Version: 2
- Date range: Since Last Sync
- Summarize Data: ON
- Batch Requests: ON
- Use separate automations for metrics and workouts

## Security notes
- never commit `.env`, `.token`, or `data/`
- use HTTPS in front of this service
- use a long random token
