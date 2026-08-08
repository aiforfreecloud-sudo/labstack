# LabStack + Cloudflare: Complete Integration Checklist

A step-by-step guide to fitting your LabStack inside Cloudflare's free tier for zero-cost, secure, autonomous operation.

---

## Part 1: Cloudflare Tunnel (Secure Ingress)

**Goal**: Expose your university server (no public IP required) through Cloudflare Tunnel.

### Checklist

- [ ] **Create Cloudflare Account** (free) at `dash.cloudflare.com`
- [ ] **Add your domain** (or use a subdomain of existing domain)
- [ ] **Install cloudflared on server**:
  ```bash
  curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o cloudflared
  chmod +x cloudflared
  sudo mv cloudflared /usr/local/bin/
  ```
- [ ] **Authenticate**:
  ```bash
  cloudflared tunnel login
  ```
- [ ] **Create Tunnel**:
  ```bash
  cloudflared tunnel create labstack-tunnel
  ```
- [ ] **Configure Routing** (`~/.cloudflared/config.yml`):
  ```yaml
  tunnel: <TUNNEL_ID>
  credentials-file: /root/.cloudflared/<TUNNEL_ID>.json
  
  ingress:
    - hostname: git.yourdomain.com
      service: http://localhost:3000    # Forgejo
    - hostname: s3.yourdomain.com
      service: http://localhost:9000    # MinIO
    - hostname: ai.yourdomain.com
      service: http://localhost:11434   # Ollama
    - hostname: webhook.yourdomain.com
      service: http://localhost:8787    # Forgejo webhook receiver (Cloudflare Worker local)
    - service: http_status:404
  ```
- [ ] **Create DNS records** (automatic via):
  ```bash
  cloudflared tunnel route dns labstack-tunnel git.yourdomain.com
  cloudflared tunnel route dns labstack-tunnel s3.yourdomain.com
  cloudflared tunnel route dns labstack-tunnel ai.yourdomain.com
  cloudflared tunnel route dns labstack-tunnel webhook.yourdomain.com
  ```
- [ ] **Run Tunnel** (add to docker-compose or systemd):
  ```bash
  cloudflared tunnel run labstack-tunnel
  ```

**Result**: Your LabStack is now accessible via HTTPS on public domains, no open ports on server.

---

## Part 2: Cloudflare AI Gateway (Free Cloud AI)

**Goal**: Route free Gemini/Groq/MiniMax APIs through Cloudflare for unified logging, rate limiting, and zero data leaks (Cloudflare handles the egress).

### Checklist

- [ ] **Create AI Gateway**:
  - Go to `dash.cloudflare.com` → AI → AI Gateway
  - Create gateway named `labstack-ai`
  - Copy gateway URL: `https://gateway.ai.cloudflare.com/v1/<ACCOUNT_ID>/labstack-ai`

- [ ] **Configure Providers**:

  | Provider | Model | Free Tier | Endpoint Suffix |
  |----------|-------|-----------|-----------------|
  | Google Gemini | gemini-1.5-flash | 1M tokens/day | `/google-ai-studio/v1beta` |
  | Groq | llama-3.1-70b-versatile | 14K tokens/min | `/groq/v1` |
  | MiniMax | MiniMax-M2.7-64K | Request via API | `/minimax/v1` |

- [ ] **Set API Keys as Secrets** (never commit):
  ```bash
  wrangler secret put GOOGLE_AI_KEY
  wrangler secret put GROQ_API_KEY
  wrangler secret put MINIMAX_API_KEY
  ```

- [ ] **Test Gateway**:
  ```bash
  curl https://gateway.ai.cloudflare.com/v1/<ACCOUNT_ID>/labstack-ai/google-ai-studio/v1beta/models/gemini-1.5-flash:generateContent \
    -H "Authorization: Bearer $GOOGLE_AI_KEY" \
    -H "Content-Type: application/json" \
    -d '{"contents":[{"parts":[{"text":"Hello"}]}]}'
  ```

**Result**: All AI calls go through Cloudflare Gateway. You get unified logs, rate limiting, and can switch models without changing student configs.

---

## Part 3: Cloudflare Workers (The "Ears" — Webhook Receiver)

**Goal**: Deploy a Cloudflare Worker that receives Forgejo webhooks and triggers MiniMax/Gemini to auto-review PRs.

### Checklist

- [ ] **Create Worker Project**:
  ```bash
  mkdir labstack-webhook && cd labstack-webhook
  wrangler init
  ```

- [ ] **Copy the webhook receiver code** (see `forgejo-webhook-receiver.js` in this repo)

- [ ] **Configure `wrangler.toml`**:
  ```toml
  name = "labstack-webhook-receiver"
  main = "src/index.js"
  compatibility_date = "2024-04-17"
  
  [vars]
  FORGEJO_URL = "https://git.yourdomain.com"
  
  # Secrets (set via wrangler secret put)
  # MINIMAX_API_KEY
  # FORGEJO_WEBHOOK_SECRET
  # FORGEJO_ADMIN_TOKEN
  ```

- [ ] **Deploy Worker**:
  ```bash
  wrangler deploy
  ```

- [ ] **Configure Forgejo Webhook**:
  1. Go to Forgejo → Repository → Settings → Webhooks
  2. Add webhook: `https://labstack-webhook-receiver.<your-subdomain>.workers.dev/webhook`
  3. Secret: same as `FORGEJO_WEBHOOK_SECRET`
  4. Trigger: Pull Request events, Push events
  5. Content-Type: `application/json`

- [ ] **Test**: Open a PR in Forgejo, check Worker logs for review response

**Result**: Every PR gets auto-reviewed by MiniMax/Gemini. Comments appear on the PR with security findings, style suggestions, and pass/fail verdict.

---

## Part 4: Cloudflare KV + Vectorize (The "Brain" — Memory)

**Goal**: Give MiniMax persistent memory so it remembers past decisions, fixes, and lab context.

### Checklist

- [ ] **Create KV Namespace**:
  ```bash
  wrangler kv:namespace create LABSTACK_MEMORY
  ```

- [ ] **Create Vectorize Index** (for RAG):
  ```bash
  wrangler vectorize create labstack-knowledge --dimensions=768 --metric=cosine
  ```

- [ ] **Update `wrangler.toml`**:
  ```toml
  [[kv_namespaces]]
  binding = "MEMORY"
  id = "<KV_NAMESPACE_ID>"
  
  [[vectorize]]
  binding = "VECTORIZE"
  index_name = "labstack-knowledge"
  ```

- [ ] **Ingest Lab Context**:
  - Store past incident resolutions: `MEMORY.put("incident:2024-01-15-db-lock", JSON.stringify({fix: "restart db"}))`
  - Store lab documentation in Vectorize for semantic search

**Result**: MiniMax can query `MEMORY` for "how did we fix the db lock last time?" and get the answer without re-reading logs.

---

## Part 5: Cloudflare R2 (Backup Storage)

**Goal**: Replace or supplement MinIO with Cloudflare R2 for zero egress cost backups.

### Checklist

- [ ] **Create R2 Bucket**:
  - Go to `dash.cloudflare.com` → R2 → Create bucket
  - Name: `labstack-backups`

- [ ] **Configure MinIO to sync to R2**:
  ```bash
  docker exec minio mc alias set r2 https://<ACCOUNT_ID>.r2.cloudflarestorage.com <ACCESS_KEY> <SECRET_KEY>
  docker exec minio mc mirror local/research-data r2/labstack-backups --watch
  ```

- [ ] **Set lifecycle rules** (auto-delete after 90 days):
  - R2 → Bucket → Settings → Object lifecycle rules

**Result**: Zero-cost backup storage with no egress fees. Students can restore from R2 if MinIO crashes.

---

## Part 6: Cloudflare Workers Cron (The "Eyes" — Monitoring)

**Goal**: Schedule a Worker to check container health every hour and alert if unhealthy.

### Checklist

- [ ] **Add Cron Trigger to Worker** (`wrangler.toml`):
  ```toml
  [triggers]
  crons = ["0 * * * *"]  # Every hour
  ```

- [ ] **Implement Health Check** (see `health-monitor.js`)

- [ ] **Configure Discord/Slack Webhook**:
  ```bash
  wrangler secret put DISCORD_WEBHOOK_URL
  ```

**Result**: Every hour, the Worker pings your LabStack. If Forgejo/MinIO/Ollama are down, you get an alert.

---

## Architecture Summary

```
┌─────────────────────────────────────────────────────────────────────┐
│                         CLOUDFLARE EDGE                              │
│                                                                       │
│  ┌──────────────┐   ┌──────────────┐   ┌──────────────┐             │
│  │   Tunnel     │   │  AI Gateway  │   │   Workers    │             │
│  │  (Ingress)   │   │  (LLM Router)│   │  (Webhooks)  │             │
│  └──────┬───────┘   └──────┬───────┘   └──────┬───────┘             │
│         │                  │                  │                      │
│         │         ┌────────┴────────┐         │                      │
│         │         │                 │         │                      │
│         ▼         ▼                 ▼         ▼                      │
│  ┌─────────────────────────────────────────────────────────┐        │
│  │                    KV + Vectorize                        │        │
│  │              (Memory + Knowledge Graph)                  │        │
│  └─────────────────────────────────────────────────────────┘        │
│                                                                       │
└─────────────────────────────────────────────────────────────────────┘
                              │
                              │ Tunnel
                              ▼
┌─────────────────────────────────────────────────────────────────────┐
│                      UNIVERSITY SERVER (On-Prem)                      │
│                                                                       │
│  ┌─────────┐   ┌─────────┐   ┌─────────┐   ┌─────────┐              │
│  │ Forgejo │   │  MinIO  │   │ Ollama  │   │ Caddy   │              │
│  │ (Git)   │   │ (S3)    │   │ (AI)    │   │ (Proxy) │              │
│  └─────────┘   └─────────┘   └─────────┘   └─────────┘              │
│                                                                       │
│  ┌─────────────────────────────────────────────────────────────┐    │
│  │                    lab-agent (Cron Container)                │    │
│  │    Reads docker ps, df -h → Sends to MiniMax via Gateway     │    │
│  └─────────────────────────────────────────────────────────────┘    │
│                                                                       │
└─────────────────────────────────────────────────────────────────────┘
```

---

## Cost Summary

| Component | Cloudflare Plan | Monthly Cost |
|-----------|-----------------|--------------|
| Tunnel | Free | €0 |
| AI Gateway | Free | €0 |
| Workers (100K requests/day) | Free | €0 |
| KV (1GB storage) | Free | €0 |
| Vectorize (5M vectors) | Free | €0 |
| R2 (10GB storage) | Free | €0 |
| **Total** | | **€0** |

---

## Next Steps

1. [ ] Complete Part 1 (Tunnel) — this is the foundation
2. [ ] Complete Part 2 (AI Gateway) — for smart MiniMax calls
3. [ ] Complete Part 3 (Webhook Worker) — for autonomous PR review
4. [ ] Complete Part 4 (Memory) — for persistent context
5. [ ] Complete Part 5 (R2) — for backup safety
6. [ ] Complete Part 6 (Cron) — for autonomous monitoring

Once all 6 parts are complete, your LabStack is fully autonomous:
- **Eyes**: Cron Workers watch container health
- **Ears**: Webhook Workers listen for PRs
- **Brain**: KV + Vectorize store memory
- **Hands**: MiniMax executes fixes via AI Gateway

You become the **supervisor**, not the **administrator**.
