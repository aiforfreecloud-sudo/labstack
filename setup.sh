#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if ! command -v docker >/dev/null 2>&1; then
  echo "docker is required. Install Docker + Docker Compose v2 first."
  exit 1
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "docker compose v2 is required."
  exit 1
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example. Edit .env and replace changeme_* values, then rerun ./setup.sh."
  exit 1
fi

set -a
source .env
set +a

if grep -q 'changeme_' .env; then
  echo "Refusing to deploy with changeme_* placeholders in .env. Replace all secrets first."
  exit 1
fi

mkdir -p data/{postgres,forgejo,minio,ollama,tabby,jupyterhub,caddy,caddy_config}
chmod +x scripts/*.sh || true

echo "[1/6] Validating compose configuration..."
docker compose config -q

echo "[2/6] Starting core services..."
docker compose up -d postgres minio minio-init forgejo caddy

echo "[3/6] Starting AI/notebook/support services..."
docker compose up -d ollama tabby jupyterhub cloudflared restic

echo "[4/6] Pulling local AI model if missing: ${OLLAMA_MODEL}"
docker compose exec -T ollama sh -lc "ollama list | awk '{print \$1}' | grep -qx '${OLLAMA_MODEL}' || ollama pull '${OLLAMA_MODEL}'"

echo "[5/6] Ensuring MinIO buckets exist..."
docker compose run --rm minio-init

echo "[6/6] Status snapshot..."
docker compose ps

cat <<EOF

LabStack deploy complete.

Routes:
- Git:      https://git.${BASE_DOMAIN}
- MinIO:    https://s3.${BASE_DOMAIN}
- S3 API:   https://api.s3.${BASE_DOMAIN}
- Tabby:    https://tabby.${BASE_DOMAIN}
- Jupyter:  https://jupyter.${BASE_DOMAIN}
- Ollama:   https://ai.${BASE_DOMAIN} (private-range restricted in Caddy)

Next:
- Run: ./scripts/healthcheck.sh
- Configure Cloudflare Tunnel public hostnames to Caddy if using tunnel mode.
EOF
