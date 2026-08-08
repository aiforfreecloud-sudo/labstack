/**
 * LabStack Forgejo Webhook Receiver
 * Cloudflare Worker for autonomous PR review by MiniMax/Gemini
 * 
 * Triggers: Pull Request opened, synchronized
 * Action: Review code for security, style, and correctness
 * Output: Comment on PR with verdict and suggestions
 */

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    
    // CORS
    if (request.method === 'OPTIONS') {
      return corsResponse();
    }
    
    // Routes
    if (url.pathname === '/health') {
      return jsonResponse({ status: 'OK', service: 'labstack-webhook-receiver' });
    }
    
    if (url.pathname === '/webhook' && request.method === 'POST') {
      return await handleWebhook(request, env);
    }
    
    if (url.pathname === '/review' && request.method === 'POST') {
      return await handleManualReview(request, env);
    }
    
    return jsonResponse({ error: 'Not found' }, 404);
  },
};

// ─── Webhook Handler ───────────────────────────────────────────────────────────

async function handleWebhook(request, env) {
  // 1. Verify signature
  const signature = request.headers.get('X-Forgejo-Signature');
  const body = await request.text();
  
  if (!verifySignature(body, signature, env.FORGEJO_WEBHOOK_SECRET)) {
    return jsonResponse({ error: 'Invalid signature' }, 401);
  }
  
  // 2. Parse payload
  let payload;
  try {
    payload = JSON.parse(body);
  } catch (e) {
    return jsonResponse({ error: 'Invalid JSON' }, 400);
  }
  
  // 3. Check event type
  const event = request.headers.get('X-Forgejo-Event');
  
  // Only handle PR events
  if (event !== 'pull_request') {
    return jsonResponse({ status: 'ignored', reason: 'not a PR event' });
  }
  
  // Only handle opened/synced PRs
  const action = payload.action;
  if (!['opened', 'synchronized', 'reopened'].includes(action)) {
    return jsonResponse({ status: 'ignored', reason: `action: ${action}` });
  }
  
  // 4. Extract PR info
  const pr = payload.pull_request;
  const repo = payload.repository;
  const prNumber = pr.number;
  const repoName = repo.name;
  const repoOwner = repo.owner.login;
  const baseBranch = pr.base.ref;
  const headBranch = pr.head.ref;
  const author = pr.user.login;
  
  console.log(`PR #${prNumber} in ${repoOwner}/${repoName} by ${author}`);
  
  // 5. Fetch diff from Forgejo
  const diff = await fetchPRDiff(env, repoOwner, repoName, prNumber);
  
  if (!diff) {
    return jsonResponse({ error: 'Failed to fetch diff' }, 500);
  }
  
  // 6. Call MiniMax/Gemini for review
  const review = await callAIReviewer(env, {
    repo: `${repoOwner}/${repoName}`,
    prNumber,
    author,
    baseBranch,
    headBranch,
    diff,
  });
  
  // 7. Post comment on PR
  await postPRComment(env, repoOwner, repoName, prNumber, review);
  
  // 8. Store in KV for memory
  await storeReviewMemory(env, repoOwner, repoName, prNumber, review);
  
  return jsonResponse({
    status: 'reviewed',
    pr: prNumber,
    verdict: review.verdict,
    issues: review.issues.length,
  });
}

// ─── Fetch PR Diff ───────────────────────────────────────────────────────────

async function fetchPRDiff(env, owner, repo, prNumber) {
  const url = `${env.FORGEJO_URL}/api/v1/repos/${owner}/${repo}/pulls/${prNumber}.diff`;
  
  const res = await fetch(url, {
    headers: {
      'Authorization': `token ${env.FORGEJO_ADMIN_TOKEN}`,
      'Accept': 'text/plain',
    },
  });
  
  if (!res.ok) {
    console.error(`Failed to fetch diff: ${res.status}`);
    return null;
  }
  
  return await res.text();
}

// ─── AI Review ───────────────────────────────────────────────────────────────

async function callAIReviewer(env, context) {
  const { repo, prNumber, author, baseBranch, headBranch, diff } = context;
  
  // Truncate diff if too long (MiniMax has 64K context)
  const maxDiffLength = 50000;
  const truncatedDiff = diff.length > maxDiffLength 
    ? diff.slice(0, maxDiffLength) + '\n\n... [TRUNCATED - diff too large]'
    : diff;
  
  const systemPrompt = `You are an autonomous code reviewer for a university PhD lab's Git server (LabStack).

Your role: Review Pull Requests for security, correctness, and style.

## Review Checklist

1. **Security Issues** (CRITICAL - Block PR)
   - SQL injection (unescaped user input in queries)
   - Command injection (exec with user input)
   - Exposed secrets/API keys in code
   - Path traversal vulnerabilities
   - Insecure deserialization

2. **Correctness Issues** (WARN)
   - Logic errors
   - Missing error handling
   - Resource leaks (unclosed files, connections)
   - Race conditions

3. **Style Issues** (INFO)
   - Inconsistent naming
   - Missing documentation
   - Code duplication

## Output Format (JSON)

Reply with ONLY valid JSON:
{
  "verdict": "APPROVE" | "REQUEST_CHANGES" | "COMMENT",
  "summary": "One-line summary of the review",
  "issues": [
    {
      "severity": "CRITICAL" | "WARN" | "INFO",
      "file": "filename.ext",
      "line": 42,
      "message": "Description of the issue",
      "suggestion": "How to fix it"
    }
  ],
  "security_check": "PASS" | "FAIL",
  "style_score": 1-10,
  "recommendation": "Detailed recommendation for the author"
}`;

  const userPrompt = `Review this Pull Request:

Repository: ${repo}
PR #${prNumber} by ${author}
Base: ${baseBranch} ← Head: ${headBranch}

## Diff

${truncatedDiff}

Provide your review as JSON.`;

  // Try MiniMax first, fallback to Gemini
  let response;
  try {
    response = await callMiniMax(env, systemPrompt, userPrompt);
  } catch (e) {
    console.log('MiniMax failed, falling back to Gemini:', e.message);
    response = await callGemini(env, systemPrompt, userPrompt);
  }
  
  // Parse JSON response
  try {
    const review = JSON.parse(response);
    return {
      verdict: review.verdict || 'COMMENT',
      summary: review.summary || 'Review completed',
      issues: review.issues || [],
      security_check: review.security_check || 'PASS',
      style_score: review.style_score || 7,
      recommendation: review.recommendation || '',
    };
  } catch (e) {
    // If AI didn't return valid JSON, wrap as comment
    return {
      verdict: 'COMMENT',
      summary: 'AI review completed (non-standard format)',
      issues: [],
      security_check: 'UNKNOWN',
      style_score: 0,
      recommendation: response,
    };
  }
}

async function callMiniMax(env, systemPrompt, userPrompt) {
  const res = await fetch('https://api.minimax.chat/v1/text/chatcompletion_v2', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${env.MINIMAX_API_KEY}`,
    },
    body: JSON.stringify({
      model: 'MiniMax-Text-01',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.3,
      max_tokens: 2048,
    }),
  });
  
  if (!res.ok) {
    throw new Error(`MiniMax error: ${res.status}`);
  }
  
  const data = await res.json();
  return data.choices?.[0]?.message?.content || '';
}

async function callGemini(env, systemPrompt, userPrompt) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${env.GOOGLE_AI_KEY}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      contents: [{
        parts: [{
          text: `${systemPrompt}\n\n${userPrompt}`
        }]
      }],
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 2048,
      },
    }),
  });
  
  if (!res.ok) {
    throw new Error(`Gemini error: ${res.status}`);
  }
  
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
}

// ─── Post PR Comment ────────────────────────────────────────────────────────

async function postPRComment(env, owner, repo, prNumber, review) {
  const emoji = {
    APPROVE: '✅',
    REQUEST_CHANGES: '❌',
    COMMENT: '💬',
  };
  
  const severityEmoji = {
    CRITICAL: '🚨',
    WARN: '⚠️',
    INFO: 'ℹ️',
  };
  
  let body = `## ${emoji[review.verdict] || '💬'} AI Review: ${review.verdict}\n\n`;
  body += `**Summary**: ${review.summary}\n\n`;
  body += `**Security Check**: ${review.security_check === 'PASS' ? '✅ PASS' : '🚨 FAIL'}\n`;
  body += `**Style Score**: ${review.style_score}/10\n\n`;
  
  if (review.issues.length > 0) {
    body += `### Issues Found (${review.issues.length})\n\n`;
    for (const issue of review.issues) {
      body += `${severityEmoji[issue.severity]} **${issue.severity}** in \`${issue.file}\`:${issue.line}\n`;
      body += `> ${issue.message}\n`;
      if (issue.suggestion) {
        body += `> 💡 ${issue.suggestion}\n`;
      }
      body += '\n';
    }
  }
  
  if (review.recommendation) {
    body += `### Recommendation\n\n${review.recommendation}\n`;
  }
  
  body += `\n---\n*Reviewed automatically by LabStack AI (MiniMax/Gemini)*`;
  
  const url = `${env.FORGEJO_URL}/api/v1/repos/${owner}/${repo}/issues/${prNumber}/comments`;
  
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `token ${env.FORGEJO_ADMIN_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ body }),
  });
  
  if (!res.ok) {
    console.error(`Failed to post comment: ${res.status}`);
  }
  
  return res.ok;
}

// ─── Store Memory ────────────────────────────────────────────────────────────

async function storeReviewMemory(env, owner, repo, prNumber, review) {
  if (!env.MEMORY) return; // KV binding optional
  
  const key = `review:${owner}/${repo}/${prNumber}`;
  const value = {
    timestamp: new Date().toISOString(),
    verdict: review.verdict,
    issues: review.issues.length,
    security_check: review.security_check,
  };
  
  await env.MEMORY.put(key, JSON.stringify(value));
}

// ─── Manual Review Endpoint ──────────────────────────────────────────────────

async function handleManualReview(request, env) {
  const body = await request.json();
  const { diff, context } = body;
  
  if (!diff) {
    return jsonResponse({ error: 'Missing diff' }, 400);
  }
  
  const review = await callAIReviewer(env, {
    repo: context?.repo || 'unknown',
    prNumber: context?.prNumber || 0,
    author: context?.author || 'unknown',
    baseBranch: context?.baseBranch || 'main',
    headBranch: context?.headBranch || 'feature',
    diff,
  });
  
  return jsonResponse(review);
}

// ─── Utilities ───────────────────────────────────────────────────────────────

function verifySignature(body, signature, secret) {
  if (!secret || !signature) return true; // Skip if no secret configured
  
  const encoder = new TextEncoder();
  const key = encoder.encode(secret);
  
  return crypto.subtle.importKey(
    'raw',
    key,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  ).then(keyObj => 
    crypto.subtle.sign('HMAC', keyObj, encoder.encode(body))
  ).then(signatureBuffer => {
    const expected = Array.from(new Uint8Array(signatureBuffer))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
    return signature === `sha256=${expected}`;
  });
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

function corsResponse() {
  return new Response(null, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Forgejo-Signature, X-Forgejo-Event',
    },
  });
}
