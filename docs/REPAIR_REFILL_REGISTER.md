# LabStack + AgentFlow Repair / Refill Register

This is the working register for redoing repairs and refilling missing tasks after the mixed LabStack / AgentFlow thread.

## Source-of-truth split

| Project | Folder | Purpose | Do not mix |
|---|---|---|---|
| LabStack | `Projects/labstack/` | University lab infra: Forgejo, PostgreSQL, MinIO, Ollama, Tabby, JupyterHub, Restic, Caddy, optional Cloudflare Tunnel | AgentFlow approval dashboard code |
| AgentFlow v2 | `Projects/agentflow-v2/` | Cloudflare Worker + KV human approval gate | LabStack compose/services |

## Repairs completed

| ID | System | Repair | Status | Acceptance check |
|---|---|---|---|---|
| R-001 | LabStack | Restored full service target beyond 5-file drop: Forgejo, PostgreSQL, MinIO, Ollama, Tabby, JupyterHub, Restic, Caddy, cloudflared | Done | `docker-compose.yml` includes all services |
| R-002 | LabStack | Added `.env.example` and stopped committing live `.env` as source config | Done | `.env.example` exists; `.env` should stay local |
| R-003 | LabStack | Fixed Forgejo LFS to use MinIO via `FORGEJO__lfs__STORAGE_TYPE=minio` and bucket settings | Done | Compose env includes `FORGEJO__lfs__STORAGE_TYPE: minio` |
| R-004 | LabStack | Made setup idempotent and secret-safe | Done | `setup.sh` refuses `changeme_*`, validates compose, skips model pull if present |
| R-005 | LabStack | Added MinIO bucket initialisation with `--ignore-existing` | Done | `minio-init` creates `forgejo-lfs`, `research-data`, `ci-artifacts`, `backups` |
| R-006 | LabStack | Added Tabby config targeting local Ollama | Done | `config/tabby-config.toml` exists |
| R-007 | LabStack | Added JupyterHub Docker build/config | Done | `jupyterhub/Dockerfile` and `jupyterhub_config.py` exist |
| R-008 | LabStack | Added healthcheck and manual backup helper scripts | Done | `scripts/healthcheck.sh`, `scripts/backup-now.sh` exist |

## Refill backlog

| ID | System | Task | Priority | Owner | Acceptance criteria |
|---|---|---|---|---|---|
| F-001 | LabStack | Fill production `.env` on the 100 GB server | High | User | No `changeme_*`; real `BASE_DOMAIN`; strong secrets |
| F-002 | LabStack | Choose ingress mode: Caddy direct or Cloudflare Tunnel | High | User | Either ports 80/443 open or `CLOUDFLARE_TUNNEL_TOKEN` set |
| F-003 | LabStack | Map Cloudflare hostnames | High | User/Zo | `git`, `s3`, `api.s3`, `tabby`, `jupyter`, `ai` resolve to stack |
| F-004 | LabStack | Run server deploy | High | User | `./setup.sh` completes and `docker compose ps` healthy |
| F-005 | LabStack | Run healthcheck | High | User/Zo | `./scripts/healthcheck.sh` returns expected service responses |
| F-006 | LabStack | Package current repaired repo as zip | Done | Zo | `Projects/labstack-repaired-mvp0.zip` exists |
| F-007 | AgentFlow v2 | Create canonical project folder and deployable files | Done | Zo | `Projects/agentflow-v2/worker.js`, `wrangler.toml`, `agentflow-v2.html` exist |
| F-008 | AgentFlow v2 | Add auth/rate-limit guard for queue writes | Done | Zo/User | Worker supports optional `AGENTFLOW_SECRET` + `x-agentflow-key` guard |
| F-009 | AgentFlow v2 | Wire 6 domains to `/dashboard` | High | User/Zo | Each domain returns dashboard and uses same backend queue |
| F-010 | AgentFlow v2 | Consolidate/commit into Forgejo repo | Medium | User | `labstack-core` and `agentflow-v2` repos created in Forgejo |

## Six Cloudflare hostnames for LabStack

Use subdomains, not path-routing, to avoid WebSocket and API path conflicts:

| Hostname | Service | Internal target |
|---|---|---|
| `git.<BASE_DOMAIN>` | Forgejo | `http://forgejo:3000` |
| `s3.<BASE_DOMAIN>` | MinIO console | `http://minio:9001` |
| `api.s3.<BASE_DOMAIN>` | MinIO S3 API | `http://minio:9000` |
| `tabby.<BASE_DOMAIN>` | Tabby | `http://tabby:8080` |
| `jupyter.<BASE_DOMAIN>` | JupyterHub | `http://jupyterhub:8000` |
| `ai.<BASE_DOMAIN>` | Ollama API | `http://ollama:11434` |

## AgentFlow v2 confirmed runtime state

- Existing Worker observed: `holy-morning-0793.aiforfreecloud.workers.dev`
- Existing endpoints validated earlier: `/`, `/queue`, `/queue/list`, `/workflow/approve`, `/audit`, `/metrics`
- Existing blocker: local `wrangler` was not authenticated, so domain routes could not be created from this workspace without Cloudflare auth/API token.

## Next execution order

1. Finish `Projects/agentflow-v2/` canonical bundle.
2. Zip `Projects/labstack/` repaired bundle.
3. User fills `.env` on server.
4. Deploy LabStack.
5. Authenticate Cloudflare or provide token.
6. Wire AgentFlow dashboard domains and LabStack subdomains.
7. Commit both folders into Forgejo as canonical repos.
