import { createHash, randomBytes } from 'node:crypto';
import { sanitizeBoard } from '../live-server.js';

const ttl = 24 * 60 * 60;
const idPattern = /^[a-f0-9]{16}$/;
const secretPattern = /^Bearer ([a-f0-9]{48})$/;

async function redis(...command) {
  const endpoint = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!endpoint || !token) throw new Error('Redis is not configured');
  const response = await fetch(endpoint, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });
  if (!response.ok) throw new Error('Redis unavailable');
  const data = await response.json();
  if (data.error) throw new Error('Redis unavailable');
  return data.result;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const url = new URL(req.url, 'https://localhost');
    const roomId = url.searchParams.get('room');
    if (roomId && !idPattern.test(roomId)) return res.status(404).end();
    if (!roomId && req.method === 'PUT') {
      const secret = secretPattern.exec(req.headers.authorization || '')?.[1];
      if (!secret) return res.status(401).end();
      const id = createHash('sha256').update(secret).digest('hex').slice(0, 16);
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      const payload = JSON.stringify(sanitizeBoard(body));
      if (Buffer.byteLength(payload) > 4 * 1024 * 1024) return res.status(413).end();
      await redis('SET', `feud:room:${id}`, payload, 'EX', ttl);
      return res.status(200).json({ id, addresses: [] });
    }
    if (!roomId) return res.status(405).end();
    if (url.searchParams.has('players')) {
      if (req.method === 'GET') {
        const secret = secretPattern.exec(req.headers.authorization || '')?.[1];
        if (!secret || createHash('sha256').update(secret).digest('hex').slice(0, 16) !== roomId) return res.status(401).end();
        const names = await redis('HVALS', `feud:players:${roomId}`);
        return res.status(200).json({ players: (names || []).map(name => ({ name })) });
      }
      if (req.method !== 'POST') return res.status(405).end();
      if (!await redis('EXISTS', `feud:room:${roomId}`)) return res.status(404).end();
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 32) : '';
      if (!name) return res.status(400).end();
      if (await redis('HLEN', `feud:players:${roomId}`) >= 64) return res.status(503).end();
      const playerId = randomBytes(12).toString('hex');
      await redis('HSET', `feud:players:${roomId}`, playerId, name);
      await redis('EXPIRE', `feud:players:${roomId}`, ttl);
      return res.status(201).json({ playerId });
    }
    if (req.method !== 'GET') return res.status(405).end();
    const payload = await redis('GET', `feud:room:${roomId}`);
    if (!payload) return res.status(404).end();
    return res.status(200).json(JSON.parse(payload));
  } catch (error) {
    return res.status(error.message === 'Redis is not configured' ? 503 : 400).json({ error: error.message });
  }
}
