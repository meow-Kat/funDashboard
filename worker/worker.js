/**
 * Minimal Cloudflare Worker + D1 voting endpoint for zhezhe-chicken-cutlet-dashboard.
 * Exposes GET /votes and POST /votes with strict Origin CORS allowlisting.
 */

function parseAllowedOrigins(env) {
  const raw = (env && env.ALLOWED_ORIGINS) || '*';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function buildCorsHeaders(request, env) {
  const allowed = parseAllowedOrigins(env);
  const origin = request.headers.get('Origin');
  let allowOrigin = '';
  if (allowed.includes('*')) {
    allowOrigin = '*';
  } else if (origin && allowed.includes(origin)) {
    allowOrigin = origin;
  }
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin'
  };
  if (allowOrigin) {
    headers['Access-Control-Allow-Origin'] = allowOrigin;
  }
  return headers;
}

function jsonResponse(data, status, corsHeaders) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders
    }
  });
}

async function readVoteCounts(db) {
  const { results } = await db
    .prepare('SELECT side, count FROM votes')
    .all();
  let bull = 0;
  let bear = 0;
  for (const row of results || []) {
    if (row.side === 'bull') bull = Number(row.count) || 0;
    if (row.side === 'bear') bear = Number(row.count) || 0;
  }
  return { bull, bear };
}

export async function handleRequest(request, env) {
  const corsHeaders = buildCorsHeaders(request, env);
  const url = new URL(request.url);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (url.pathname !== '/votes') {
    return jsonResponse({ error: 'Not Found' }, 404, corsHeaders);
  }

  if (!env || !env.DB) {
    return jsonResponse({ error: 'Database binding missing' }, 500, corsHeaders);
  }

  if (request.method === 'GET') {
    const counts = await readVoteCounts(env.DB);
    return jsonResponse(counts, 200, corsHeaders);
  }

  if (request.method === 'POST') {
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400, corsHeaders);
    }

    const side = body && body.side;
    if (side !== 'bull' && side !== 'bear') {
      return jsonResponse({ error: "Field 'side' must be 'bull' or 'bear'" }, 400, corsHeaders);
    }

    await env.DB.prepare('INSERT OR IGNORE INTO votes (side, count) VALUES (?, 0)')
      .bind(side)
      .run();
    await env.DB.prepare('UPDATE votes SET count = count + 1 WHERE side = ?')
      .bind(side)
      .run();

    const counts = await readVoteCounts(env.DB);
    return jsonResponse(counts, 200, corsHeaders);
  }

  return jsonResponse({ error: 'Method Not Allowed' }, 405, corsHeaders);
}

export default {
  fetch: handleRequest
};
