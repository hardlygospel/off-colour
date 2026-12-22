import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, checkClue, scoreFor } from '../js/game.js';

function setup(n = 3, seconds = 60) {
  let clock = 0;
  const g = new Game({ now: () => clock });
  const ids = Array.from({ length: n }, (_, i) => g.join(`t${i}`, `P${i}`).id);
  g.act(ids[0], { do: 'settings', seconds }, true);
  assert.equal(g.act(ids[0], { do: 'start' }, true), null);
  return { g, ids, wait: (ms) => { clock += ms; } };
}
const clue = (g, text) => g.act(g.turn.giver, { do: 'clue', pick: 0, text });
const others = (g) => g.players.filter((p) => p.id !== g.turn.giver).map((p) => p.id);

test('clue rules', () => {
  assert.ok(checkClue('').error);
  assert.ok(checkClue('one two three four').error);
  assert.ok(checkClue('Sea-Green').error);
  assert.equal(checkClue('  wet   slate ').text, 'wet slate');
  assert.equal(checkClue('redwood').text, 'redwood');
});

test('exact pin scores 100, opposite side scores near nothing', () => {
  const t = { x: 0.6, y: 0 };
  assert.equal(scoreFor(t, t), 100);
  assert.ok(scoreFor({ x: 0.62, y: 0.03 }, t) > 85);
  assert.ok(scoreFor({ x: -0.6, y: 0 }, t) < 5);
  assert.equal(scoreFor(null, t), 0);
});

test('full turn, scoring and secrecy', () => {
  const { g } = setup();
  const [a, b] = others(g);
  assert.equal(g.view(a).turn.options, null);
  assert.equal(clue(g, 'old brick'), null);
  assert.equal(g.view(a).turn.target, null);
  g.act(a, { do: 'pin', ...g.turn.target, lock: true });
  assert.equal(g.view(b).turn.pins, null);
  assert.ok(g.act(a, { do: 'pin', x: 0, y: 0 }));
  g.act(b, { do: 'pin', x: 5, y: 5, lock: true });
  assert.equal(g.phase, 'clue2');
  assert.ok(g.view(g.turn.giver).turn.pins);
  assert.equal(g.view(a).turn.pins, null);
  clue(g, 'in rain');
  g.act(a, { do: 'pin', lock: true });
  g.act(b, { do: 'pin', lock: true });
  assert.equal(g.phase, 'reveal');
  assert.equal(g.player(a).score, 110);
  assert.equal(g.player(g.turn.giver).score, g.turn.results.average);
  assert.ok(g.view(b).turn.target);
});

test('clock closes pins and keeps unlocked ones', () => {
  const { g, wait } = setup(3, 30);
  clue(g, 'moss');
  g.act(others(g)[0], { do: 'pin', x: 0.1, y: 0.1 });
  assert.equal(g.tick(), false);
  wait(30001);
  assert.equal(g.tick(), true);
  assert.equal(g.phase, 'clue2');
  clue(g, 'moss');
  wait(30001); g.tick();
  assert.equal(g.phase, 'reveal');
  assert.equal(g.turn.results.rows.length, 2);
});

test('everyone gives once per lap, then the game ends and restarts', () => {
  const { g, ids } = setup(4);
  const seen = [];
  while (g.phase !== 'end') { seen.push(g.turn.giver); g.act(ids[0], { do: 'skip' }, true); }
  assert.deepEqual([...seen].sort(), [...ids].sort());
  assert.equal(g.act(ids[0], { do: 'again' }, true), null);
  assert.equal(g.phase, 'lobby');
});

test('dropouts do not stall the game and can come back', () => {
  const { g } = setup(3);
  clue(g, 'moss');
  const [a, b] = others(g);
  g.act(a, { do: 'pin', x: 0, y: 0.5, lock: true });
  g.leave(b);
  assert.equal(g.phase, 'clue2');
  assert.equal(g.join(g.player(b).token, 'x').id, b);
  assert.equal(g.player(b).online, true);
});

test('guests cannot use host controls', () => {
  const { g, ids } = setup();
  for (const d of ['skip', 'next', 'again', 'start', 'settings', 'nope']) assert.ok(g.act(ids[1], { do: d }));
  assert.ok(g.act(ids[1], null));
});
