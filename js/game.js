// Rules engine. No DOM, no network. Runs in the host's browser; everyone else
// receives view(id), which leaves out anything that player shouldn't know.
import { clampToDisc, distance } from './colour.js';

export const MAX_PLAYERS = 12;
export const MAX_WORDS = 3;
const CLOSEST_BONUS = 10;
const BANNED = new Set(('red orange yellow green blue purple violet indigo pink brown black white grey gray '
  + 'cyan magenta teal turquoise maroon navy beige crimson scarlet reddish greenish bluish yellowish pinkish '
  + 'purplish brownish light lighter dark darker pale paler').split(' '));

export function scoreFor(pin, target) {
  if (!pin) return 0;
  return Math.round(100 * Math.exp(-((distance(pin, target) / 0.13) ** 2)));
}

export function checkClue(raw) {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return { error: 'Type a clue first.' };
  if (text.length > 40) return { error: 'Keep it under 40 characters.' };
  if (text.split(' ').length > MAX_WORDS) return { error: `${MAX_WORDS} words at most.` };
  const bad = text.toLowerCase().split(/[^\p{L}]+/u).find((w) => BANNED.has(w));
  if (bad) return { error: `"${bad}" is off limits. No colour names, no light or dark.` };
  return { text };
}

export class Game {
  constructor({ random = Math.random, now = Date.now } = {}) {
    this.random = random;
    this.now = now;
    this.players = [];
    this.nextId = 1;
    this.settings = { laps: 1, seconds: 60 };
    this.phase = 'lobby';
    this.turn = null;
    this.queue = [];
    this.turnNo = 0;
  }

  player(id) { return this.players.find((p) => p.id === id); }

  join(token, rawName) {
    let p = this.players.find((q) => q.token === token);
    if (p) { p.online = true; return { id: p.id }; }
    if (this.players.length >= MAX_PLAYERS) return { error: 'That room is full.' };
    const base = String(rawName ?? '').trim().replace(/\s+/g, ' ').slice(0, 16) || 'Player';
    let name = base;
    for (let n = 2; this.players.some((q) => q.name.toLowerCase() === name.toLowerCase()); n++) name = `${base} ${n}`;
    p = { id: this.nextId++, token, name, score: 0, online: true };
    this.players.push(p);
    if (this.phase !== 'lobby' && this.phase !== 'end') this.queue.push(p.id);
    return { id: p.id };
  }

  leave(id) {
    const p = this.player(id);
    if (!p) return;
    p.online = false;
    if (this.phase === 'lobby') this.players = this.players.filter((q) => q !== p);
    this.advanceIfReady();
  }

  // Every move goes through here. Returns an error string, or null if accepted.
  act(id, a, isHost = false) {
    const t = this.turn;
    const giver = t && t.giver === id;
    switch (a?.do) {
      case 'settings':
        if (!isHost || this.phase !== 'lobby') return 'Only the host can change that.';
        if ([1, 2, 3].includes(a.laps)) this.settings.laps = a.laps;
        if ([0, 30, 60, 90].includes(a.seconds)) this.settings.seconds = a.seconds;
        return null;
      case 'start': {
        if (!isHost || this.phase !== 'lobby') return 'Only the host can start.';
        const ids = this.players.filter((p) => p.online).map((p) => p.id);
        if (ids.length < 2) return 'You need at least two players.';
        for (let i = ids.length - 1; i > 0; i--) {
          const j = Math.floor(this.random() * (i + 1));
          [ids[i], ids[j]] = [ids[j], ids[i]];
        }
        this.queue = Array.from({ length: this.settings.laps }, () => ids).flat();
        this.turnNo = 0;
        this.nextTurn();
        return null;
      }
      case 'clue': {
        if (!giver || !['clue1', 'clue2'].includes(this.phase)) return 'Not your clue to give.';
        if (this.phase === 'clue1' && !t.options[a.pick]) return 'Pick a colour first.';
        const { text, error } = checkClue(a.text);
        if (error) return error;
        if (this.phase === 'clue1') t.target = t.options[a.pick];
        t.clues.push(text);
        t.locked.clear();
        this.phase = this.phase === 'clue1' ? 'pin1' : 'pin2';
        t.deadline = this.settings.seconds ? this.now() + this.settings.seconds * 1000 : null;
        this.advanceIfReady();
        return null;
      }
      case 'pin': {
        if (giver || !['pin1', 'pin2'].includes(this.phase)) return 'Pins are closed.';
        if (t.locked.has(id)) return 'You already locked in.';
        if (Number.isFinite(a.x) && Number.isFinite(a.y)) t.pins[id] = clampToDisc(a.x, a.y);
        if (a.lock) {
          if (!t.pins[id]) return 'Drop a pin on the wheel first.';
          t.locked.add(id);
          this.advanceIfReady();
        }
        return null;
      }
      case 'skip':
        if (!isHost) return 'Only the host can skip.';
        if (['clue1', 'clue2'].includes(this.phase)) this.nextTurn();
        else if (['pin1', 'pin2'].includes(this.phase)) this.closePins();
        return null;
      case 'next':
        if (!isHost || this.phase !== 'reveal') return 'Only the host can move on.';
        this.nextTurn();
        return null;
      case 'again':
        if (!isHost || this.phase !== 'end') return 'Only the host can restart.';
        this.players = this.players.filter((p) => p.online);
        this.players.forEach((p) => { p.score = 0; });
        this.turn = null;
        this.phase = 'lobby';
        return null;
      default:
        return 'Unknown move.';
    }
  }

  nextTurn() {
    let giver;
    while (this.queue.length && !giver) giver = this.player(this.queue.shift());
    // Anyone who has dropped out loses their go.
    while (giver && !giver.online) giver = this.queue.length ? this.player(this.queue.shift()) : null;
    if (!giver) { this.phase = 'end'; this.turn = null; return; }
    const start = this.random() * Math.PI * 2;
    const options = [0, 1, 2].map((i) => {
      const h = start + (i + (this.random() - 0.5) * 0.7) * ((Math.PI * 2) / 3);
      const r = Math.sqrt(0.02 + this.random() * 0.9);
      return { x: r * Math.cos(h), y: r * Math.sin(h) };
    });
    this.turnNo++;
    this.turn = { giver: giver.id, options, target: null, clues: [], pins: {}, locked: new Set(), deadline: null, results: null };
    this.phase = 'clue1';
  }

  guessers() { return this.players.filter((p) => p.online && p.id !== this.turn.giver); }

  advanceIfReady() {
    if (!['pin1', 'pin2'].includes(this.phase)) return;
    const g = this.guessers();
    if (g.length && g.every((p) => this.turn.locked.has(p.id))) this.closePins();
  }

  // Call regularly. Returns true if the clock moved the game on.
  tick() {
    const d = this.turn?.deadline;
    if (!d || this.now() < d) return false;
    this.closePins();
    return true;
  }

  closePins() {
    const t = this.turn;
    t.deadline = null;
    if (this.phase === 'pin1') { this.phase = 'clue2'; return; }
    const rows = this.players
      .filter((p) => p.id !== t.giver && (p.online || t.pins[p.id]))
      .map((p) => ({ id: p.id, pin: t.pins[p.id] ?? null, points: scoreFor(t.pins[p.id], t.target), bonus: 0 }));
    const best = Math.max(0, ...rows.map((r) => r.points));
    const average = rows.length ? Math.round(rows.reduce((s, r) => s + r.points, 0) / rows.length) : 0;
    if (rows.length > 1 && best > 0) rows.forEach((r) => { if (r.points === best) r.bonus = CLOSEST_BONUS; });
    rows.forEach((r) => { this.player(r.id).score += r.points + r.bonus; });
    this.player(t.giver).score += average;
    t.results = { rows: rows.sort((a, b) => b.points - a.points), average };
    this.phase = 'reveal';
  }

  view(id) {
    const t = this.turn;
    const v = {
      you: id, phase: this.phase, settings: { ...this.settings },
      players: this.players.map(({ id: pid, name, score, online }) => ({ id: pid, name, score, online })),
      turnNo: this.turnNo, turnsLeft: this.queue.length,
    };
    if (!t) return v;
    const giver = t.giver === id, reveal = this.phase === 'reveal';
    v.turn = {
      giver: t.giver, clues: [...t.clues], locked: [...t.locked],
      msLeft: t.deadline ? Math.max(0, t.deadline - this.now()) : null,
      myPin: t.pins[id] ?? null,
      options: giver && this.phase === 'clue1' ? t.options : null,
      target: giver || reveal ? t.target : null,
      // The clue giver sees where pins landed once the first pass closes.
      pins: reveal || (giver && ['clue2', 'pin2'].includes(this.phase)) ? { ...t.pins } : null,
      results: reveal ? t.results : null,
    };
    return v;
  }
}
