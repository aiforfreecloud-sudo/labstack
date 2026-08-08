/**
 * LabStack Health Monitor
 * Cloudflare Worker with Cron Trigger
 * 
 * Runs every hour to check container health and alert on issues
 */

export default {
  async scheduled(event, env, ctx) {
    await checkLabStackHealth(env);
  },
  
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    
    if (url.pathname === '/health') {
      return jsonResponse({ status: 'OK', service: 'labstack-health-monitor' });
    }
    
    if (url.pathname === '/check') {
      const result = await checkLabStackHealth(env);
      return jsonResponse(result);
    }
    
    return jsonResponse({ error: 'Not found' }, 404);
  },
};

async function checkLabStackHealth(env) {
  const results = {
    timestamp: new Date().toISOString(),
    services: {},
    alerts: [],
    overall: 'healthy',
  };
  
  // 1. Check Forgejo
  try {
    const forgejoRes = await fetch(`${env.FORGEJO_URL}/api/v1/version`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
    });
    
    if (forgejoRes.ok) {
      const data = await forgejoRes.json();
      results.services.forgejo = { status: 'healthy', version: data.version };
    } else {
      results.services.forgejo = { status: 'unhealthy', code: forgejoRes.status };
      results.alerts.push('🚨 Forgejo returned non-200 status');
      results.overall = 'degraded';
    }
  } catch (e) {
    results.services.forgejo = { status: 'down', error: e.message };
    results.alerts.push('🚨 Forgejo is unreachable');
    results.overall = 'critical';
  }
  
  // 2. Check MinIO
  try {
    const minioRes = await fetch(`${env.MINIO_URL}/minio/health/live`);
    
    if (minioRes.ok) {
      results.services.minio = { status: 'healthy' };
    } else {
      results.services.minio = { status: 'unhealthy', code: minioRes.status };
      results.alerts.push('⚠️ MinIO health check failed');
      results.overall = 'degraded';
    }
  } catch (e) {
    results.services.minio = { status: 'down', error: e.message };
    results.alerts.push('🚨 MinIO is unreachable');
    results.overall = 'critical';
  }
  
  // 3. Check Ollama
  try {
    const ollamaRes = await fetch(`${env.OLLAMA_URL}/api/tags`);
    
    if (ollamaRes.ok) {
      const data = await ollamaRes.json();
      results.services.ollama = { 
        status: 'healthy', 
        models: data.models?.map(m => m.name) || [] 
      };
    } else {
      results.services.ollama = { status: 'unhealthy', code: ollamaRes.status };
      results.alerts.push('⚠️ Ollama health check failed');
      results.overall = 'degraded';
    }
  } catch (e) {
    results.services.ollama = { status: 'down', error: e.message };
    results.alerts.push('🚨 Ollama is unreachable');
    results.overall = 'critical';
  }
  
  // 4. Check Disk Space (via external endpoint if configured)
  if (env.DISK_MONITOR_URL) {
    try {
      const diskRes = await fetch(env.DISK_MONITOR_URL);
      if (diskRes.ok) {
        const data = await diskRes.json();
        const usedPercent = parseInt(data.used_percent);
        
        results.services.disk = { 
          status: usedPercent > 90 ? 'critical' : usedPercent > 80 ? 'warning' : 'healthy',
          used_percent: usedPercent,
        };
        
        if (usedPercent > 90) {
          results.alerts.push(`🚨 Disk at ${usedPercent}% - critical!`);
          results.overall = 'critical';
        } else if (usedPercent > 80) {
          results.alerts.push(`⚠️ Disk at ${usedPercent}% - warning`);
          if (results.overall === 'healthy') results.overall = 'warning';
        }
      }
    } catch (e) {
      results.services.disk = { status: 'unknown', error: e.message };
    }
  }
  
  // 5. Store result in KV
  if (env.MEMORY) {
    await env.MEMORY.put(`health:${Date.now()}`, JSON.stringify(results), {
      expirationTtl: 60 * 60 * 24 * 7, // 7 days
    });
  }
  
  // 6. Send alerts if needed
  if (results.alerts.length > 0) {
    await sendAlert(env, results);
  }
  
  return results;
}

async function sendAlert(env, results) {
  // Discord webhook
  if (env.DISCORD_WEBHOOK_URL) {
    const color = results.overall === 'critical' ? 0xFF0000 
                : results.overall === 'degraded' ? 0xFFA500 
                : 0xFFFF00;
    
    const fields = Object.entries(results.services).map(([name, data]) => ({
      name: name.toUpperCase(),
      value: data.status === 'healthy' ? '✅ Healthy' 
           : data.status === 'down' ? '🚨 Down'
           : `⚠️ ${data.status}`,
      inline: true,
    }));
    
    await fetch(env.DISCORD_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        embeds: [{
          title: `LabStack Health: ${results.overall.toUpperCase()}`,
          color,
          fields,
          footer: { text: results.timestamp },
        }],
      }),
    });
  }
  
  // Slack webhook
  if (env.SLACK_WEBHOOK_URL) {
    const statusEmoji = results.overall === 'critical' ? ':rotating_light:' 
                      : results.overall === 'degraded' ? ':warning:' 
                      : ':information_source:';
    
    await fetch(env.SLACK_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: `${statusEmoji} *LabStack Health Alert*\n\n${results.alerts.join('\n')}\n\nOverall: ${results.overall}`,
      }),
    });
  }
  
  // Email via Mailchannels (if configured)
  if (env.EMAIL_RECIPIENT) {
    // Would require Mailchannels or other email service
    console.log('Email alert would be sent to:', env.EMAIL_RECIPIENT);
  }
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
