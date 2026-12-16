import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../worker/worker.js';

function createMockD1(initialRows = { bull: 0, bear: 0 }) {
  const table = new Map();
  for (const [side, count] of Object.entries(initialRows)) {
    table.set(side, count);
  }

  return {
    table,
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      const execute = async (args) => {
        if (normalized.startsWith('SELECT side, count FROM votes')) {
          const results = Array.from(table.entries()).map(([side, count]) => ({ side, count }));
          return { results };
        }
        if (normalized.startsWith('INSERT OR IGNORE INTO votes (side, count) VALUES (?, 0)')) {
          const side = args[0];
          if (!table.has(side)) {
            table.set(side, 0);
          }
          return { success: true };
        }
        if (normalized.startsWith('UPDATE votes SET count = count + 1 WHERE side = ?')) {
          const side = args[0];
          if (table.has(side)) {
            table.set(side, table.get(side) + 1);
          }
          return { success: true };
        }
        throw new Error(`Unexpected SQL in mock D1: ${normalized}`);
      };

      return {
        all: () => execute([]),
        run: () => execute([]),
        bind(...args) {
          return {
            all: () => execute(args),
            run: () => execute(args)
          };
        }
      };
    }
  };
}

const ALLOWED_ORIGINS = 'https://kevincheng6.github.io,http://localhost:8000';

describe('Cloudflare Worker /votes API', () => {
  it('handles OPTIONS /votes CORS preflight for allowed and disallowed origins', async () => {
    const env = { DB: createMockD1(), ALLOWED_ORIGINS };

    const allowedRes = await handleRequest(
      new Request('https://worker.example/votes', {
        method: 'OPTIONS',
        headers: { Origin: 'https://kevincheng6.github.io' }
      }),
      env
    );
    assert.equal(allowedRes.status, 204);
    assert.equal(allowedRes.headers.get('Access-Control-Allow-Origin'), 'https://kevincheng6.github.io');
    assert.equal(allowedRes.headers.get('Access-Control-Allow-Methods'), 'GET, POST, OPTIONS');
    assert.equal(allowedRes.headers.get('Access-Control-Allow-Headers'), 'Content-Type');
    assert.equal(allowedRes.headers.get('Vary'), 'Origin');

    const disallowedRes = await handleRequest(
      new Request('https://worker.example/votes', {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example' }
      }),
      env
    );
    assert.equal(disallowedRes.status, 204);
    assert.equal(disallowedRes.headers.get('Access-Control-Allow-Origin'), null);
    assert.equal(disallowedRes.headers.get('Vary'), 'Origin');
  });

  it('GET /votes returns 200 with { bull, bear } counts and CORS headers', async () => {
    const env = {
      DB: createMockD1({ bull: 12, bear: 45 }),
      ALLOWED_ORIGINS
    };

    const res = await handleRequest(
      new Request('https://worker.example/votes', {
        method: 'GET',
        headers: { Origin: 'https://kevincheng6.github.io' }
      }),
      env
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://kevincheng6.github.io');
    assert.deepEqual(await res.json(), { bull: 12, bear: 45 });
  });

  it('POST /votes increments bull and bear atomically and returns updated counts', async () => {
    const db = createMockD1({ bull: 3, bear: 7 });
    const env = { DB: db, ALLOWED_ORIGINS };

    const bullRes = await handleRequest(
      new Request('https://worker.example/votes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://kevincheng6.github.io'
        },
        body: JSON.stringify({ side: 'bull' })
      }),
      env
    );
    assert.equal(bullRes.status, 200);
    assert.deepEqual(await bullRes.json(), { bull: 4, bear: 7 });

    const bearRes = await handleRequest(
      new Request('https://worker.example/votes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://kevincheng6.github.io'
        },
        body: JSON.stringify({ side: 'bear' })
      }),
      env
    );
    assert.equal(bearRes.status, 200);
    assert.deepEqual(await bearRes.json(), { bull: 4, bear: 8 });

    // Also verify INSERT OR IGNORE works on an unseeded table and concurrent votes do not lose updates
    const emptyEnv = { DB: createMockD1({}), ALLOWED_ORIGINS };
    const initRes = await handleRequest(
      new Request('https://worker.example/votes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ side: 'bull' })
      }),
      emptyEnv
    );
    assert.equal(initRes.status, 200);
    assert.deepEqual(await initRes.json(), { bull: 1, bear: 0 });

    await Promise.all([
      handleRequest(
        new Request('https://worker.example/votes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ side: 'bull' })
        }),
        emptyEnv
      ),
      handleRequest(
        new Request('https://worker.example/votes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ side: 'bear' })
        }),
        emptyEnv
      )
    ]);
    const afterConcurrent = await handleRequest(
      new Request('https://worker.example/votes', { method: 'GET' }),
      emptyEnv
    );
    assert.deepEqual(await afterConcurrent.json(), { bull: 2, bear: 1 });
  });

  it('rejects invalid JSON, invalid side, unknown route, unsupported method, and missing DB binding', async () => {
    const env = { DB: createMockD1({ bull: 1, bear: 2 }), ALLOWED_ORIGINS };

    const badJsonRes = await handleRequest(
      new Request('https://worker.example/votes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://kevincheng6.github.io'
        },
        body: '{invalid-json'
      }),
      env
    );
    assert.equal(badJsonRes.status, 400);
    assert.deepEqual(await badJsonRes.json(), { error: 'Invalid JSON body' });
    assert.equal(badJsonRes.headers.get('Access-Control-Allow-Origin'), 'https://kevincheng6.github.io');

    const badSideRes = await handleRequest(
      new Request('https://worker.example/votes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ side: 'hold' })
      }),
      env
    );
    assert.equal(badSideRes.status, 400);
    assert.deepEqual(await badSideRes.json(), { error: "Field 'side' must be 'bull' or 'bear'" });

    const notFoundRes = await handleRequest(
      new Request('https://worker.example/other', { method: 'GET' }),
      env
    );
    assert.equal(notFoundRes.status, 404);
    assert.deepEqual(await notFoundRes.json(), { error: 'Not Found' });

    const methodNotAllowedRes = await handleRequest(
      new Request('https://worker.example/votes', { method: 'DELETE' }),
      env
    );
    assert.equal(methodNotAllowedRes.status, 405);
    assert.deepEqual(await methodNotAllowedRes.json(), { error: 'Method Not Allowed' });

    const missingDbRes = await handleRequest(
      new Request('https://worker.example/votes', { method: 'GET' }),
      { ALLOWED_ORIGINS }
    );
    assert.equal(missingDbRes.status, 500);
    assert.deepEqual(await missingDbRes.json(), { error: 'Database binding missing' });

    const undefinedEnvRes = await handleRequest(
      new Request('https://worker.example/votes', { method: 'GET' }),
      undefined
    );
    assert.equal(undefinedEnvRes.status, 500);
    assert.equal(undefinedEnvRes.headers.get('Access-Control-Allow-Origin'), '*');
  });
});
