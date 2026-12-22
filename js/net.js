// Peer-to-peer rooms. The host's browser holds the game; guests send moves
// and get back their own view of the state.
import { Game } from './game.js';
import { PEER_OPTIONS } from './config.js';

const PREFIX = 'off-colour-v1-';
const ALPHABET = 'ACDEFGHJKLMNPQRTUVWXY';
const BEAT = 4000, DEAD = 20000;

export const cleanCode = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
const makeCode = () => Array.from(crypto.getRandomValues(new Uint32Array(5)), (n) => ALPHABET[n % ALPHABET.length]).join('');
const newPeer = (id) => (id ? new window.Peer(id, PEER_OPTIONS) : new window.Peer(PEER_OPTIONS));

export function hostRoom({ name, token, onState, onError, onReady }) {
  const game = new Game();
  const me = game.join(token, name).id;
  const links = new Map(); // player id -> connection
  let peer, code;

  const broadcast = () => {
    for (const [id, c] of links) if (c.open) c.send({ t: 'state', view: game.view(id) });
    onState(game.view(me));
  };

  const accept = (conn) => {
    let id = null;
    conn.seen = Date.now();
    conn.on('data', (m) => {
      conn.seen = Date.now();
      if (m?.t === 'beat') { conn.send({ t: 'beat' }); return; }
      if (m?.t === 'hello' && id === null && typeof m.token === 'string') {
        const r = game.join(m.token, m.name);
        if (r.error || r.id === me) { conn.send({ t: 'refused', msg: r.error ?? 'You are already in this room.' }); return; }
        id = r.id;
        const old = links.get(id);
        links.set(id, conn);
        old?.close();
        broadcast();
      } else if (m?.t === 'act' && id !== null && links.get(id) === conn) {
        const err = game.act(id, m.a, false);
        if (err) conn.send({ t: 'error', msg: err });
        broadcast();
      }
    });
    const gone = () => {
      if (id === null || links.get(id) !== conn) return;
      links.delete(id);
      game.leave(id);
      broadcast();
    };
    conn.on('close', gone);
    conn.on('error', gone);
    conn.gone = gone;
  };

  const open = () => {
    code = makeCode();
    peer = newPeer(PREFIX + code);
    peer.on('open', () => { onReady(code); broadcast(); });
    peer.on('connection', accept);
    peer.on('disconnected', () => setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, 2000));
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id' && !peer.open) { peer.destroy(); open(); }
      else if (['network', 'server-error', 'socket-error', 'browser-incompatible'].includes(e.type)) {
        onError('Can\'t reach the matchmaking server. Players already in the room are fine; new ones can\'t join until it returns.');
      }
    });
  };
  open();

  setInterval(() => {
    for (const c of links.values()) if (Date.now() - c.seen > DEAD) { c.gone(); c.close(); }
    if (game.tick()) broadcast();
  }, 500);

  return {
    isHost: true,
    act(a) { const err = game.act(me, a, true); if (err) onError(err); broadcast(); },
  };
}

export function joinRoom({ code, name, token, onState, onError, onLost, onRefused }) {
  let conn, peer, last = 0, tries = 0, joined = false, stopped = false, waiting = false;

  const retry = () => {
    if (stopped || waiting) return;
    if (++tries > (joined ? 6 : 1)) {
      stopped = true;
      peer?.destroy();
      onRefused(joined ? 'Lost the room. The host has probably closed their tab.' : `No room called ${code}. Check the code with whoever is hosting.`);
      return;
    }
    if (joined) onLost();
    waiting = true;
    setTimeout(() => { waiting = false; connect(); }, joined ? 2500 : 700);
  };

  const connect = () => {
    peer?.destroy();
    const mine = newPeer();
    peer = mine;
    last = Date.now();
    const current = () => peer === mine && !stopped;
    mine.on('open', () => {
      conn = mine.connect(PREFIX + code, { reliable: true });
      conn.on('open', () => { last = Date.now(); conn.send({ t: 'hello', token, name }); });
      conn.on('data', (m) => {
        if (!current()) return;
        last = Date.now();
        if (m.t === 'state') { joined = true; tries = 0; onState(m.view); }
        else if (m.t === 'error') onError(m.msg);
        else if (m.t === 'refused') { stopped = true; onRefused(m.msg); mine.destroy(); }
      });
      conn.on('close', () => current() && retry());
    });
    mine.on('error', () => current() && !conn?.open && retry());
  };
  connect();

  setInterval(() => {
    if (stopped || waiting) return;
    if (conn?.open) conn.send({ t: 'beat' });
    if (Date.now() - last > DEAD) retry();
  }, BEAT);

  return {
    isHost: false,
    act(a) { if (conn?.open) conn.send({ t: 'act', a }); else onError('Reconnecting. Try again in a second.'); },
  };
}
