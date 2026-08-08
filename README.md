# LabStack MVP-0

Zero-recurring-cost AI + DevOps research platform for a university/lab server.

## Current repaired scope

This repo is wired for:

- Forgejo + PostgreSQL — Git, PRs, issues, SSH, LFS
- MinIO — S3-compatible storage for LFS, datasets, CI artifacts, backups
- Ollama — local AI model serving
- Tabby — self-hosted code assistant connected to Ollama
- JupyterHub — notebook surface for lab users
- Restic — encrypted backup worker
- Caddy — reverse proxy and TLS entrypoint
- Optional Cloudflare Tunnel — outbound-only ingress for closed firewalls

AgentFlow v2 is intentionally **not** stored here. It lives in `../agentflow-v2`.

## Files

```text
labstack/
├── .env.example
├── docker-compose.yml
├── Caddyfile
├── setup.sh
├── ai-gateway.md
├── CLOUDFLARE_INTEGRATION_CHECKLIST.md
├── config/tabby-config.toml
├── jupyterhub/Dockerfile
├── jupyterhub/jupyterhub_config.py
├── scripts/healthcheck.sh
├── scripts/backup-now.sh
└── docs/REPAIR_REFILL_REGISTER.md
```

## Deploy

```bash
cp .env.example .env
nano .env      # replace every changeme_* value and set BASE_DOMAIN
./setup.sh
```

`setup.sh` refuses to deploy while placeholder secrets remain.

## Cloudflare hostnames

Point these public hostnames to Caddy through Cloudflare Tunnel, or directly to Caddy if ports 80/443 are open:

| Hostname | Service |
|---|---|
| `git.<domain>` | Forgejo |
| `s3.<domain>` | MinIO console |
| `api.s3.<domain>` | MinIO S3 API |
| `tabby.<domain>` | Tabby |
| `jupyter.<domain>` | JupyterHub |
| `ai.<domain>` | Ollama API, private-range restricted in Caddy |

## Validate

```bash
bash -n setup.sh
bash -n scripts/healthcheck.sh
bash -n scripts/backup-now.sh
docker compose config -q
```

If Docker is unavailable in the current environment, at least run YAML parsing and shell syntax checks.

## Repair / refill state

See `docs/REPAIR_REFILL_REGISTER.md` for the running list of what was repaired, what remains, and the acceptance criteria.
