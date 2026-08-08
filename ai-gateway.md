# How to route Cloud AI for Free (Zero Data Leaks)

If the local Ollama model isn't smart enough for a complex PhD task, route free cloud APIs through Cloudflare.

## Step 1: Create Cloudflare AI Gateway
1. Go to dashboard.cloudflare.com -> AI -> AI Gateway.
2. Create a gateway. Copy the URL (e.g., `https://gateway.ai.cloudflare.com/v1/ACCOUNT_ID/university-gw`)

## Step 2: Use Free Cloud Models

Students put these in their `continue.dev` config or code scripts:

### Google Gemini 1.5 Flash (1 Million Token Context)
- Get free API key from Google AI Studio.
- Base URL: `https://gateway.ai.cloudflare.com/v1/ACCOUNT_ID/university-gw/google-ai-studio/v1beta`
- Cost: $0 (within free limits)

### Groq (Llama 3.1 70B - 800 tokens/sec instant speed)
- Get free API key from console.groq.com.
- Base URL: `https://gateway.ai.cloudflare.com/v1/ACCOUNT_ID/university-gw/groq/v1`
- Cost: $0 (within free limits)