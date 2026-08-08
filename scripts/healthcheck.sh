#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

docker compose ps

echo "--- HTTP checks from inside network ---"
docker compose exec -T caddy wget -qO- http://forgejo:3000/api/healthz || true
docker compose exec -T caddy wget -qO- http://minio:9000/minio/health/live || true
docker compose exec -T caddy wget -qO- http://ollama:11434/api/version || true
docker compose exec -T caddy wget -qO- http://tabby:8080 || true
