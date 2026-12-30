import { normalize, number, strikesForTeam } from './game.js';
import { createHash, randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';

const rooms = new Map();
const maxBytes = 4 * 1024 * 1024;
const lifetime = 24 * 60 * 60 * 1000;

function prune() {
  for (const [id, room] of rooms) {
    if (room.updated + lifetime > Date.now()) continue;
    for (const client of room.clients) client.end();
    rooms.delete(id);
  }
}

export function sanitizeBoard(state) {
  if (!state?.config?.rounds?.[0] || !state.rounds?.[0] || !Array.isArray(state.adjustments)) throw Error('Invalid board');
  const config = normalize({ ...state.config, rounds: [state.config.rounds[0]], sounds: {} });
  const live = state.rounds[0];
  const revealed = config.rounds[0].answers.flatMap((_, i) => live.revealed?.includes(i) ? [i] : []);
  return {
    roundResult: state.roundResult && [0, 1].includes(state.roundResult.team) ? {
      team: state.roundResult.team, round: number(state.roundResult.round, 1, 100),
      points: number(state.roundResult.points, 0, 1e12)
    } : null,
    started: state.started !== false, finished: !!state.finished,
    celebration: state.celebration && typeof state.celebration.id === 'string' ? {
      team: state.celebration.team === 0 || state.celebration.team === 1 ? state.celebration.team : null,
      id: state.celebration.id.slice(0, 80), time: number(state.celebration.time, 0, Number.MAX_SAFE_INTEGER)
    } : null,
    config, index: 0, roundNumber: number(state.roundNumber, 1, 100),
    rounds: [{ revealed, teamStrikes: [strikesForTeam(live, 0), strikesForTeam(live, 1)], activeTeam: live.activeTeam === 1 ? 1 : 0, strikes: number(live.strikes, 0, 3), question: !!live.question, winner: null }],
    preferences: { motion: !!state.preferences?.motion },
    adjustments: [0, 1].map(i => number(state.adjustments[i], -1e12, 1e12)),
  };
}

export async function serveLive(req, res, url) {
  prune();
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'PUT' && url.pathname === '/api/live') {
    const secret = /^Bearer ([a-f0-9]{48})$/.exec(req.headers.authorization || '')?.[1];
    if (!secret) return res.writeHead(401).end();
    const id = createHash('sha256').update(secret).digest('hex').slice(0, 16);
    let room = rooms.get(id);
    if (!room && rooms.size >= 64) return res.writeHead(503).end();
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxBytes) return res.writeHead(413).end();
      chunks.push(chunk);
    }
    let payload;
    try {
      payload = JSON.stringify(sanitizeBoard(JSON.parse(Buffer.concat(chunks).toString())));
    } catch { return res.writeHead(400).end(); }
    room ??= { clients: new Set(), players: new Map() };
    room.updated = Date.now();
    room.payload = payload;
    rooms.set(id, room);
    for (const client of room.clients) client.write('data: ' + payload + '\n\n');
    const addresses = Object.values(networkInterfaces()).flat()
      .filter(item => item?.family === 'IPv4' && !item.internal).map(item => item.address);
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id, addresses, players: [...room.players.values()] }));
  }
  const playerRoom = /^\/api\/live\/([a-f0-9]{16})\/players$/.exec(url.pathname)?.[1];
  if (playerRoom) {
    const room = rooms.get(playerRoom);
    if (!room) return res.writeHead(404).end();
    if (req.method === 'GET') {
      const secret = /^Bearer ([a-f0-9]{48})$/.exec(req.headers.authorization || '')?.[1];
      if (!secret || createHash('sha256').update(secret).digest('hex').slice(0, 16) !== playerRoom) return res.writeHead(401).end();
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ players: [...room.players.values()] }));
    }
    if (req.method !== 'POST') return res.writeHead(405).end();
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 1024) return res.writeHead(413).end();
    }
    let name;
    try { name = JSON.parse(body).name.trim().slice(0, 32); } catch { return res.writeHead(400).end(); }
    if (!name) return res.writeHead(400).end();
    if (room.players.size >= 64) return res.writeHead(503).end();
    const playerId = randomBytes(12).toString('hex');
    room.players.set(playerId, { name, joined: Date.now() });
    return res.writeHead(201, { 'Content-Type': 'application/json' }).end(JSON.stringify({ playerId }));
  }
  const id = /^\/api\/live\/([a-f0-9]{16})$/.exec(url.pathname)?.[1];
  const room = rooms.get(id);
  if (!room) return res.writeHead(404).end();
  if (req.method === 'GET' && url.searchParams.has('poll')) {
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(room.payload);
  }
  if (req.method !== 'GET') return res.writeHead(405).end();
  if (room.clients.size >= 32) return res.writeHead(503).end();
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
  room.clients.add(res);
  res.write('data: ' + room.payload + '\n\n');
  const heartbeat = setInterval(() => res.write(': connected\n\n'), 15000);
  res.on('close', () => { clearInterval(heartbeat); room.clients.delete(res); });
}
