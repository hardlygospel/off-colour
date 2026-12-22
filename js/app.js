import { cssAt, clampToDisc, paintWheel } from './colour.js';
import { hostRoom, joinRoom, cleanCode } from './net.js';

const $ = (id) => document.getElementById(id);
const store = (s, k, v) => { try { return v === undefined ? s.getItem(k) : s.setItem(k, v); } catch { return null; } };

// One token per tab, so a refresh rejoins as the same player.
let token = store(sessionStorage, 'token');
if (!token) { token = crypto.getRandomValues(new Uint32Array(4)).join('-'); store(sessionStorage, 'token', token); }

const ui = {
  screen: 'home', room: null, code: cleanCode(location.hash), view: null, deadline: null,
  pin: null, pick: null, text: '', name: store(localStorage, 'name') ?? '', stage: '', joinCode: cleanCode(location.hash),
};

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'bg') el.style.background = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 5000);
}

const act = (a) => ui.room.act(a);
const nameOf = (id) => ui.view.players.find((p) => p.id === id)?.name ?? 'Someone';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ---------- connecting ----------
function onState(view) {
  const stage = `${view.turnNo}/${view.phase}`;
  if (stage !== ui.stage) {
    if (view.phase === 'clue1' || view.phase === 'lobby') { ui.pin = null; ui.pick = null; }
    ui.text = '';
    ui.stage = stage;
    if (view.turn?.myPin) ui.pin = view.turn.myPin;
  }
  ui.pin ??= view.turn?.myPin ?? null;
  ui.view = view;
  ui.deadline = view.turn?.msLeft != null ? Date.now() + view.turn.msLeft : null;
  ui.screen = 'game';
  render();
}

function saveName() {
  ui.name = ui.name.trim();
  if (!ui.name) { toast('Enter a name first.'); $('name')?.focus(); return false; }
  store(localStorage, 'name', ui.name);
  return true;
}

function host() {
  if (!saveName()) return;
  ui.screen = 'wait'; ui.waiting = 'Opening a room…'; render();
  ui.room = hostRoom({
    name: ui.name, token, onState, onError: toast,
    onReady(code) { ui.code = code; history.replaceState(null, '', `#${code}`); render(); },
  });
  addEventListener('beforeunload', (e) => e.preventDefault());
}

function join() {
  if (!saveName()) return;
  if (ui.joinCode.length !== 5) { toast('Room codes are five letters.'); $('code')?.focus(); return; }
  ui.code = ui.joinCode;
  history.replaceState(null, '', `#${ui.code}`);
  ui.screen = 'wait'; ui.waiting = `Joining ${ui.code}…`; render();
  ui.room = joinRoom({
    code: ui.code, name: ui.name, token, onState, onError: toast,
    onLost: () => toast('Lost the connection. Trying to get back in.'),
    onRefused(msg) { ui.screen = 'home'; ui.view = null; ui.stage = ''; ui.room = null; render(); toast(msg); },
  });
}

async function copyLink() {
  const url = location.href.split('#')[0] + '#' + ui.code;
  try { await navigator.clipboard.writeText(url); toast('Link copied.'); } catch { toast(url); }
}

// ---------- panels ----------
function home() {
  const joining = ui.joinCode.length === 5;
  return [
    h('h1', {}, 'Off Colour'),
    h('p', {}, 'Describe a colour without naming it. Everyone else hunts for it on the wheel.'),
    h('form', { onsubmit: (e) => { e.preventDefault(); if (ui.joinCode) join(); else host(); } },
      h('label', {}, 'Your name', h('input', { id: 'name', maxlength: 16, autocomplete: 'nickname', value: ui.name, oninput: (e) => { ui.name = e.target.value; } })),
      h('label', {}, 'Room code', h('input', {
        id: 'code', class: 'code', maxlength: 5, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', value: ui.joinCode,
        oninput: (e) => { ui.joinCode = cleanCode(e.target.value); render(); },
      })),
      h('div', { class: 'row' },
        h('button', { type: 'button', id: 'join', class: joining ? null : 'plain', onclick: join }, 'Join room'),
        h('button', { type: 'button', id: 'host', class: joining ? 'plain' : null, onclick: host }, 'Host a new room'))),
  ];
}

function lobby(v) {
  const isHost = ui.room.isHost;
  const pick = (id, label, key, opts) => h('label', {}, label,
    h('select', { id, onchange: (e) => act({ do: 'settings', [key]: Number(e.target.value) }) },
      opts.map(([n, t]) => h('option', { value: n, selected: v.settings[key] === n }, t))));
  return [
    h('div', {}, h('p', { class: 'muted' }, 'Room code'), h('p', { class: 'roomcode', id: 'roomcode' }, ui.code)),
    h('div', { class: 'row' }, h('button', { class: 'plain', id: 'copy', onclick: copyLink }, 'Copy invite link')),
    h('div', {}, h('p', { class: 'muted' }, plural(v.players.length, 'player') + ' in'),
      h('h2', {}, v.players.map((p) => p.name).join(', '))),
    isHost && h('div', { class: 'pair' },
      pick('laps', 'Turns each', 'laps', [[1, 'One'], [2, 'Two'], [3, 'Three']]),
      pick('seconds', 'Time to guess', 'seconds', [[30, '30 seconds'], [60, '60 seconds'], [90, '90 seconds'], [0, 'No limit']])),
    isHost
      ? h('div', {}, h('button', { id: 'start', disabled: v.players.length < 2, onclick: () => act({ do: 'start' }) }, 'Start game'),
        v.players.length < 2 && h('p', { class: 'muted' }, 'You need at least one more player. Keep this tab open: the game runs in it.'))
      : h('p', { class: 'muted' }, 'Waiting for the host to start.'),
  ];
}

const clueLines = (t) => h('div', { class: 'clues' }, t.clues.map((c) => h('span', {}, c)));

function clueForm(v, first) {
  const t = v.turn;
  const ready = !first || ui.pick !== null;
  return h('form', { onsubmit: (e) => { e.preventDefault(); act({ do: 'clue', pick: ui.pick, text: ui.text }); } },
    h('label', {}, first ? 'Your clue' : 'Your second clue',
      h('input', { id: 'clue', maxlength: 40, autocomplete: 'off', value: ui.text, oninput: (e) => { ui.text = e.target.value; } })),
    h('p', { class: 'muted' }, 'Up to three words. No colour names, no light or dark.'),
    h('div', {}, h('button', { id: 'send', disabled: !ready }, 'Give clue')));
}

function giving(v) {
  const t = v.turn;
  if (v.phase === 'clue1') return [
    h('h2', {}, 'Your turn. Pick a colour and describe it.'),
    h('div', { class: 'picks' }, t.options.map((o, i) => h('button', {
      type: 'button', id: `pick${i}`, bg: cssAt(o), 'aria-pressed': String(ui.pick === i), 'aria-label': `Colour ${i + 1}`,
      onclick: () => { ui.pick = i; render(); },
    }, h('b', {}, String(i + 1))))),
    clueForm(v, true),
  ];
  if (v.phase === 'clue2') return [
    h('h2', {}, 'Here\'s where they landed. Steer them closer.'),
    h('div', { class: 'reveal', bg: cssAt(t.target) }), guesses(v), clueLines(t), clueForm(v, false),
  ];
  return [clueLines(t), h('div', { class: 'reveal', bg: cssAt(t.target) }), progress(v)];
}

// The colour each player picked, so the giver can compare them with the target above.
function guesses(v) {
  const { giver, pins } = v.turn;
  return h('ul', { class: 'guesses', 'aria-label': 'Colours picked' },
    v.players.filter((p) => p.id !== giver && (p.online || pins[p.id])).map((p) => h('li', {},
      h('i', { class: pins[p.id] ? null : 'none', bg: pins[p.id] && cssAt(pins[p.id]) }),
      h('span', {}, p.name), !pins[p.id] && h('small', {}, 'no pin'))));
}

function progress(v) {
  const g = v.players.filter((p) => p.online && p.id !== v.turn.giver);
  const left = g.filter((p) => !v.turn.locked.includes(p.id)).map((p) => p.name);
  return h('p', { class: 'muted' }, left.length ? `Still choosing: ${left.join(', ')}` : 'Everyone is in.');
}

function guessing(v) {
  const t = v.turn, who = nameOf(t.giver);
  if (v.phase === 'clue1') return [h('h2', {}, `${who} is picking a colour and a clue.`), h('p', { class: 'muted' }, 'You\'ll drop a pin on the wheel where you think it is.')];
  if (v.phase === 'clue2') return [clueLines(t), h('h2', {}, `${who} is writing a second clue.`), h('p', { class: 'muted' }, 'You\'ll get one chance to move your pin.')];
  const locked = t.locked.includes(v.you);
  const second = v.phase === 'pin2';
  return [
    h('p', { class: 'muted' }, second ? `${who}'s second clue is in. Move your pin or leave it.` : `${who}'s clue`),
    clueLines(t),
    h('div', { id: 'swatch', class: ui.pin ? 'swatch full' : 'swatch', bg: ui.pin && cssAt(ui.pin) }, ui.pin ? '' : 'Click the wheel to drop your pin'),
    locked ? progress(v)
      : h('div', {}, h('button', { id: 'lock', disabled: !ui.pin, onclick: () => act({ do: 'pin', ...ui.pin, lock: true }) }, second ? 'Lock it in' : 'Lock pin')),
  ];
}

function reveal(v) {
  const t = v.turn, r = t.results, top = r.rows[0];
  const line = !top || !top.points ? 'Nobody was near it.'
    : r.rows.length === 1 ? `${nameOf(top.id)} scored ${top.points}.` : `${nameOf(top.id)} got closest.`;
  return [
    clueLines(t),
    h('div', { class: 'reveal', bg: cssAt(t.target) }),
    h('h2', {}, line),
    h('ul', { class: 'scores' },
      r.rows.map((x) => h('li', {}, h('i', { bg: x.pin ? cssAt(x.pin) : 'none' }),
        h('span', { class: 'who' }, nameOf(x.id), ' ', x.bonus ? h('small', {}, `closest, +${x.bonus}`) : x.pin ? null : h('small', {}, 'no pin')),
        h('span', { class: 'n' }, `+${x.points + x.bonus}`))),
      h('li', {}, h('i', { bg: cssAt(t.target) }), h('span', { class: 'who' }, nameOf(t.giver), ' ', h('small', {}, 'gave the clues, gets the average')), h('span', { class: 'n' }, `+${r.average}`))),
    ui.room.isHost
      ? h('div', {}, h('button', { id: 'next', onclick: () => act({ do: 'next' }) }, v.turnsLeft ? 'Next turn' : 'Final scores'))
      : h('p', { class: 'muted' }, 'Waiting for the host to continue.'),
  ];
}

function standings(v) {
  return h('ol', { class: 'scores flat' }, [...v.players].sort((a, b) => b.score - a.score).map((p) =>
    h('li', { class: p.online ? null : 'off' }, h('span', { class: 'who' }, p.name, p.online ? null : h('small', {}, ' away')), h('span', { class: 'n' }, String(p.score)))));
}

function ending(v) {
  const best = Math.max(...v.players.map((p) => p.score));
  const w = v.players.filter((p) => p.score === best).map((p) => p.name);
  return [
    h('h1', {}, w.length > 1 ? 'A tie' : `${w[0]} wins`),
    w.length > 1 && h('h2', {}, w.join(' and ')),
    standings(v),
    ui.room.isHost ? h('div', {}, h('button', { id: 'again', onclick: () => act({ do: 'again' }) }, 'Play again')) : h('p', { class: 'muted' }, 'The host can start another game.'),
  ];
}

function panel() {
  const v = ui.view;
  if (ui.screen === 'home') return home();
  if (ui.screen === 'wait' || !ui.code) return [h('h2', {}, ui.waiting)];
  if (v.phase === 'lobby') return lobby(v);
  if (v.phase === 'end') return ending(v);
  if (v.phase === 'reveal') return reveal(v);
  const body = v.turn.giver === v.you ? giving(v) : guessing(v);
  if (ui.room.isHost) {
    const label = v.phase.startsWith('clue') ? `Skip ${v.turn.giver === v.you ? 'my' : `${nameOf(v.turn.giver)}'s`} turn` : 'Close guessing now';
    body.push(h('div', {}, h('button', { id: 'skip', class: 'link', onclick: () => act({ do: 'skip' }) }, label)));
  }
  return body;
}

// ---------- drawing ----------
function render() {
  const keep = document.activeElement;
  const id = keep?.id, sel = keep?.tagName === 'INPUT' ? [keep.selectionStart, keep.selectionEnd] : null;
  const inPanel = $('panel').contains(keep);
  $('panel').replaceChildren(...panel().filter(Boolean));
  if (inPanel && id) {
    const el = $(id);
    el?.focus({ preventScroll: true });
    if (sel && el?.setSelectionRange) el.setSelectionRange(...sel);
  }
  document.body.className = ui.screen === 'game' ? 'game' : 'home';
  const v = ui.view, playing = ui.screen === 'game' && v?.turn;
  $('top').replaceChildren(
    ui.screen === 'home' ? '' : h('span', { class: 'name' }, 'Off Colour'),
    playing ? h('div', { class: 'right' }, h('span', { class: 'clock', id: 'clock' }),
      h('span', {}, `${v.players.find((p) => p.id === v.you)?.score ?? 0} points`), h('span', {}, `Turn ${v.turnNo} of ${v.turnNo + v.turnsLeft}`), h('span', {}, ui.code)) : '');
  drawPins();
  drawClock();
}

const canPin = () => {
  const v = ui.view;
  return ui.screen === 'game' && ['pin1', 'pin2'].includes(v.phase) && v.turn.giver !== v.you && !v.turn.locked.includes(v.you);
};

function drawPins() {
  const t = ui.screen === 'game' ? ui.view.turn : null, out = [], lines = [];
  const put = (p, cls, text = '') => {
    const el = h('div', { class: `pin ${cls}` }, text);
    el.style.left = `${(p.x + 1) * 50}%`; el.style.top = `${(p.y + 1) * 50}%`;
    out.push(el);
  };
  $('wheel').classList.toggle('live', canPin());
  if (t) {
    t.options?.forEach((o, i) => put(o, 'option', String(i + 1)));
    if (t.pins) for (const [id, p] of Object.entries(t.pins)) {
      if (t.target) for (const c of ['under', '']) {
        const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        for (const [k, n] of [['x1', p.x], ['y1', p.y], ['x2', t.target.x], ['y2', t.target.y]]) l.setAttribute(k, n);
        l.setAttribute('class', c); lines.push(l);
      }
      put(p, 'other', nameOf(Number(id)).slice(0, 4));
    }
    if (t.target) put(t.target, 'target');
    if (!t.pins && t.giver !== ui.view.you && ui.pin) put(ui.pin, 'mine');
  }
  $('lines').replaceChildren(...lines);
  $('pins').replaceChildren(...out);
}

function drawClock() {
  const el = $('clock');
  if (el) el.textContent = ui.deadline ? `${Math.max(0, Math.ceil((ui.deadline - Date.now()) / 1000))}s` : '';
}
setInterval(drawClock, 250);

// ---------- wheel input ----------
function movePin(x, y, commit) {
  const first = !ui.pin;
  ui.pin = clampToDisc(x, y);
  drawPins();
  if (first) render();
  else { const s = $('swatch'); if (s) s.style.background = cssAt(ui.pin); }
  // Sent unlocked, so it still counts if the clock runs out.
  if (commit) act({ do: 'pin', ...ui.pin });
}
const wheel = $('wheel');
const fromEvent = (e, commit) => {
  const b = wheel.getBoundingClientRect();
  movePin(((e.clientX - b.left) / b.width) * 2 - 1, ((e.clientY - b.top) / b.height) * 2 - 1, commit);
};
let dragging = false;
wheel.addEventListener('pointerdown', (e) => { if (!canPin()) return; dragging = true; wheel.setPointerCapture(e.pointerId); fromEvent(e, false); });
wheel.addEventListener('pointermove', (e) => { if (dragging && canPin()) fromEvent(e, false); });
wheel.addEventListener('pointerup', (e) => { if (dragging && canPin()) fromEvent(e, true); dragging = false; });
wheel.addEventListener('pointercancel', () => { dragging = false; });
wheel.addEventListener('keydown', (e) => {
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!d || !canPin()) return;
  e.preventDefault();
  const s = e.shiftKey ? 0.1 : 0.02, p = ui.pin ?? { x: 0, y: 0 };
  movePin(p.x + d[0] * s, p.y + d[1] * s, true);
});

paintWheel($('disc'));
render();
