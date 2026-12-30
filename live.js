import { publicBoard } from './game.js';

export function livePublisher(getSession, onProblem) {
  const storage = 'friendly-feud-share-key';
  let secret;
  try { secret = sessionStorage.getItem(storage); } catch {}
  let inFlight;
  let pending = false;
  let retry;
  async function flush() {
    let result;
    do {
      pending = false;
      const response = await fetch('./api/live', {
        method: 'PUT',
        headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
        body: JSON.stringify(publicBoard(getSession())), signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('Sharing needs the running Friendly Feud Node server.');
      result = await response.json();
    } while (pending);
    return result;
  }
  function update() {
    if (!secret) return;
    pending = true;
    clearTimeout(retry);
    if (!inFlight) inFlight = flush().catch(error => {
      retry = setTimeout(() => update()?.catch(() => {}), 5000);
      throw error;
    }).finally(() => { inFlight = null; });
    return inFlight;
  }
  setInterval(() => { if (secret) update()?.catch(() => {}); }, 4 * 60 * 1000);
  return {
    update() { update()?.catch(() => onProblem('Player link offline. Retrying…')); },
    async share() {
      if (!secret) {
        secret = Array.from(crypto.getRandomValues(new Uint8Array(24)), n => n.toString(16).padStart(2, '0')).join('');
        try { sessionStorage.setItem(storage, secret); } catch {}
      }
      const { id, addresses } = await update();
      const url = new URL(location.href);
      url.search = '?room=' + id;
      url.hash = '';
      const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (loopback && !addresses.length) throw new Error('Connect the host to Wi-Fi or Ethernet to share a player link.');
      return (loopback ? addresses : [url.hostname]).map(host => {
        url.hostname = host;
        return url.href;
      });
    },
  };
}

export function watchRoom(id, onState, onStatus) {
  async function connect() {
    try {
      const response = await fetch('./api/live/' + encodeURIComponent(id) + '?poll=1', { cache: 'no-store' });
      if (!response.ok) throw Error();
      onState(await response.json());
      onStatus('');
    } catch {
      onStatus('Waiting for the host connection…');
    }
    setTimeout(connect, 2500);
  }
  connect();
}
