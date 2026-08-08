# LabStack Quick Start Guide

## What You Have Now

Your `Projects/labstack/` folder contains everything needed for autonomous lab operations:

| File | Purpose |
|------|---------|
| `docker-compose.yml` | Core stack: Forgejo, MinIO, Ollama, Caddy |
| `.env` | Your configured domain & passwords (already set for git.sydney.edu.pl) |
| `setup.sh` | One-command deployment script |
| `Caddyfile` | Reverse proxy routing |
| `ai-gateway.md` | How to route free cloud AI through Cloudflare |
| `CLOUDFLARE_INTEGRATION_CHECKLIST.md` | **Complete guide to fit LabStack inside Cloudflare** |
| `forgejo-webhook-receiver.js` | **Cloudflare Worker for MiniMax/Gemini auto-PR review** |
| `health-monitor.js` | **Cloudflare Worker for autonomous health checks** |
| `webhook-wrangler.toml` | Configuration for deploying Workers |
| `FOUNDER_BRIEF.pdf` | **Pitch document for faculty/administrators** |

---

## Deploy Right Now (3 Steps)

If you have SSH access to your university server:

### Step 1: Upload to Server
```bash
scp -r Projects/labstack user@your-server:~/LabStack-MVP0
```

### Step 2: SSH and Deploy
```bash
ssh user@your-server
cd ~/LabStack-MVP0
sudo bash setup.sh
```

### Step 3: Access
- **Git**: https://git.sydney.edu.pl
- **Storage**: https://git.sydney.edu.pl/s3
- **AI**: https://git.sydney.edu.pl/ai

---

## Deploy Autonomous Agent (OpenHands)

On your server, run:

```bash
docker run -d \
  --name openhands-agent \
  -p 3001:3000 \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v ~/LabStack-MVP0:/workspace:rw \
  --add-host=host.docker.internal:host-gateway \
  -e SANDBOX_RUNTIME_CONTAINER_IMAGE=docker.all-hands.ai/all-hands-ai/runtime:0.9 \
  all-hands-ai/openhands:latest
```

Then open `http://<your-server-ip>:3001` and paste the master directive:

```
You are an autonomous DevOps agent for a university PhD lab (LabStack).
Your mission: Monitor and maintain the LabStack platform.

INFRASTRUCTURE:
- Server: git.sydney.edu.pl
- Stack: Forgejo (Git/CI), MinIO (S3 Storage), Ollama (Local AI:7b), Caddy (Proxy)
- You have CLI access via the OpenHands agent to execute docker, bash, and git commands.

RULES (FOLLOW STRICTLY):
1. If sent DOCKER LOGS or SYSTEM ALERTS: Diagnose root cause. Execute the fix command autonomously (e.g., docker restart forgejo). Reply with a 1-line summary.
2. If sent a GIT WEBHOOK (PR/Commit): Review code for security (SQLi, exposed keys) and syntax. If safe, approve. If unsafe, comment with fix.
3. If DISK > 90%: Auto-purge oldest MinIO CI artifacts.
4. Never expose .env passwords in public logs.
5. Keep responses under 50 words unless asked to expand.
```

---

## Deploy Cloudflare Workers (Ears + Eyes)

### Webhook Receiver (Auto PR Review)

```bash
cd Projects/labstack
wrangler deploy forgejo-webhook-receiver.js --name labstack-webhook-receiver
```

Set secrets:
```bash
wrangler secret put MINIMAX_API_KEY
wrangler secret put FORGEJO_ADMIN_TOKEN
```

### Health Monitor (Autonomous Checks)

Add to `wrangler.toml`:
```toml
[triggers]
crons = ["0 * * * *"]  # Every hour
```

---

## What MiniMax Needs

To make the system truly autonomous with minimal writing:

### 1. Master Directive (Write Once)
Copy the rules above into MiniMax's system prompt.

### 2. Eyes (Cron Container)
Add to your `docker-compose.yml`:
```yaml
  lab-agent:
    image: alpine:latest
    restart: always
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - ./agent-script.sh:/agent.sh
    entrypoint: ["/bin/sh", "-c", "apk add --no-cache curl jq && while true; do sh /agent.sh; sleep 3600; done"]
```

### 3. Ears (Forgejo Webhooks)
Configure in Forgejo UI:
- URL: `https://labstack-webhook-receiver.your-subdomain.workers.dev/webhook`
- Events: Pull Request, Push
- Secret: matches `FORGEJO_WEBHOOK_SECRET`

### 4. Brain (KV Memory)
Already configured in `webhook-wrangler.toml` — MiniMax remembers past fixes.

---

## Summary

| Piece | File | Status |
|-------|------|--------|
| Core Stack | `docker-compose.yml` | ✅ Ready |
| Deploy Script | `setup.sh` | ✅ Ready |
| Domain Config | `.env` | ✅ Configured (git.sydney.edu.pl) |
| Cloudflare Guide | `CLOUDFLARE_INTEGRATION_CHECKLIST.md` | ✅ Complete |
| Webhook Receiver | `forgejo-webhook-receiver.js` | ✅ Ready to deploy |
| Health Monitor | `health-monitor.js` | ✅ Ready to deploy |
| Founder's Brief | `FOUNDER_BRIEF.pdf` | ✅ Generated |
| Master Directive | See above | ✅ Ready to paste |

**You have everything. SSH to your server and run `setup.sh`.**
