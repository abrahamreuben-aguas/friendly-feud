import test from 'node:test';
import assert from 'node:assert/strict';
import handler from './api/live.js';
import { publicBoard, sample, start } from './game.js';

test('Vercel room API persists a board and joins a read-only player', async () => {
  const originalFetch = globalThis.fetch;
  const data = new Map();
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test';
  globalThis.fetch = async (_, options) => {
    const [command, key, ...args] = JSON.parse(options.body);
    let result;
    if (command === 'SET') { data.set(key, args[0]); result = 'OK'; }
    if (command === 'GET') result = data.get(key) ?? null;
    if (command === 'EXISTS') result = Number(data.has(key));
    if (command === 'HLEN') result = data.get(key)?.size ?? 0;
    if (command === 'HSET') { const hash = data.get(key) ?? new Map(); hash.set(args[0], args[1]); data.set(key, hash); result = 1; }
    if (command === 'HVALS') result = [...(data.get(key)?.values() ?? [])];
    if (command === 'EXPIRE') result = 1;
    return { ok: true, async json() { return { result }; } };
  };
  const call = async (method, url, body, authorization) => {
    const req = { method, url, body, headers: { authorization } };
    const res = {
      headers: {}, code: 200, payload: null,
      setHeader(key, value) { this.headers[key] = value; },
      status(code) { this.code = code; return this; },
      json(value) { this.payload = value; return this; },
      end() { return this; },
    };
    await handler(req, res);
    return res;
  };
  try {
    const secret = 'b'.repeat(48);
    const auth = 'Bearer ' + secret;
    const published = await call('PUT', '/api/live', publicBoard(start(sample)), auth);
    assert.equal(published.code, 200);
    const id = published.payload.id;
    assert.equal((await call('GET', `/api/live?room=${id}`)).payload.config.title, 'Friendly Feud');
    assert.equal((await call('POST', `/api/live?room=${id}&players=1`, { name: 'Alex' })).code, 201);
    assert.equal((await call('GET', `/api/live?room=${id}&players=1`)).code, 401);
    assert.deepEqual((await call('GET', `/api/live?room=${id}&players=1`, null, auth)).payload.players, [{ name: 'Alex' }]);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  }
});
