import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { serveLive } from './live-server.js';
import { publicBoard, sample, start } from './game.js';

async function request(method, path, body = '', authorization = '') {
  const req = Readable.from(body ? [Buffer.from(body)] : []);
  req.method = method;
  req.headers = { authorization };
  const res = {
    status: 200, headers: {}, body: '',
    setHeader(key, value) { this.headers[key] = value; },
    writeHead(status, headers = {}) { this.status = status; Object.assign(this.headers, headers); return this; },
    end(text = '') { this.body += text; return this; },
  };
  await serveLive(req, res, new URL(path, 'http://localhost'));
  return res;
}

test('a player can join a live room but only its host can list names', async () => {
  const secret = 'a'.repeat(48);
  const auth = 'Bearer ' + secret;
  const created = await request('PUT', '/api/live', JSON.stringify(publicBoard(start(sample))), auth);
  assert.equal(created.status, 200);
  const { id } = JSON.parse(created.body);
  const joined = await request('POST', `/api/live/${id}/players`, JSON.stringify({ name: 'Morgan' }));
  assert.equal(joined.status, 201);
  assert.ok(JSON.parse(joined.body).playerId);
  assert.equal((await request('GET', `/api/live/${id}/players`)).status, 401);
  const listed = await request('GET', `/api/live/${id}/players`, '', auth);
  assert.deepEqual(JSON.parse(listed.body).players.map(p => p.name), ['Morgan']);
});
