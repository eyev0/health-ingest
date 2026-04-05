# Deploying health-ingest with Caddy

## Option A: Docker Compose (recommended)
```bash
git clone https://github.com/your-user/health-ingest.git
cd health-ingest
cp .env.example .env
# edit .env and set a real HEALTH_INGEST_TOKEN
mkdir -p data
sudo docker compose up -d --build
sudo docker compose logs -f
```

This publishes the service only on `127.0.0.1:8787` and restarts it with `unless-stopped`.

## Option B: systemd (without Docker)
Copy `systemd.service.example` to `/etc/systemd/system/health-ingest.service` and adjust paths/user if needed, then:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now health-ingest
sudo systemctl status health-ingest
```

## Caddy
Add a site block like this to your Caddy config:

```caddyfile
health.example.com {
    encode gzip zstd
    reverse_proxy 127.0.0.1:8787
}
```

Then reload Caddy:
```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

## Test
```bash
curl http://127.0.0.1:8787/healthz
curl https://health.example.com/healthz
curl -X POST https://health.example.com/ingest/metrics \
  -H 'content-type: application/json' \
  -H 'x-api-key: YOUR_TOKEN' \
  -d '{"hello":"world"}'
```

## Recommended iPhone automation config
- Automation 1: `/ingest/metrics`
- Automation 2: `/ingest/workouts`
- Header: `X-API-Key: YOUR_TOKEN`
- Format: JSON
- Export version: 2
- Date range: Since Last Sync
- Summarize Data: ON (for metrics)
- Batch requests: ON

## Notes
- keep the app bound to `127.0.0.1`; Caddy should be the only public entrypoint
- raw payloads are stored in `data/raw/...`
- request index is `data/events.ndjson`
- if you need custom parsing later, add a processor that tails `events.ndjson`
