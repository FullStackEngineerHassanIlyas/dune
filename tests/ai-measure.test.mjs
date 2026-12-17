import test from 'node:test';
import assert from 'node:assert/strict';
import { matrix, passiveMatrix, openingSummary, summarize, runGame } from '../scripts/measure-ai.mjs';

test('passive-player coverage includes both house counts and difficulties for twelve seeds', () => {
  const games = passiveMatrix();
  assert.equal(games.length, 48);
  assert.equal(new Set(games.map(g => g.id)).size, 48);
  for (const houses of [3, 4]) for (const difficulty of ['normal', 'hard']) {
    const group = games.filter(g => g.houses === houses && g.difficulty === difficulty);
    assert.deepEqual(group.map(g => g.seed), Array.from({ length: 12 }, (_, i) => i + 1));
    assert.ok(group.every(g => g.size === 64 && g.passive === true));
  }
});

test('a passive player has no brain and every rival opening is observed', () => {
  const result = runGame({ id: 'passive-check', seed: 1, size: 64, houses: 3, difficulty: 'hard', passive: true }, 9);
  assert.equal(result.playerHasBrain, false);
  assert.equal(result.openingComplete, true);
  assert.deepEqual(result.openingWaves.map(w => w.house).sort(), ['harkonnen', 'ordos']);
  assert.equal(result.openingOnPlayer, result.openingWaves.filter(w => w.target === 'atreides').length);
});

test('opening summaries exclude repeated waves and flag an unobserved rival', () => {
  const first = { house: 'harkonnen', target: 'atreides', seconds: 200 };
  const second = { house: 'ordos', target: 'harkonnen', seconds: 201 };
  assert.deepEqual(openingSummary([first, second, { house: 'ordos', target: 'atreides', seconds: 300 }], ['harkonnen', 'ordos']),
    { openingWaves: [first, second], openingOnPlayer: 1, openingComplete: true });
  assert.equal(openingSummary([first], ['harkonnen', 'ordos']).openingComplete, false);
});

test('the measurement matrix freezes forty legal games including twelve default four-house seeds', () => {
  const games = matrix();
  assert.equal(games.length, 40);
  assert.equal(new Set(games.map(g => g.id)).size, 40);
  assert.equal(games.filter(g => g.group === 'default').length, 12);
  assert.deepEqual([...new Set(games.map(g => g.houses))].sort(), [2, 3, 4]);
  assert.deepEqual([...new Set(games.map(g => g.difficulty))].sort(), ['easy', 'hard', 'normal']);
  assert.ok(games.every(g => g.houses !== 4 || g.size >= 64));
});

test('censored games are not counted as completed wins or within the pacing window', () => {
  assert.deepEqual(summarize([{ endSeconds: 1199 }, { endSeconds: 1200 }, { endSeconds: 2400 }, { endSeconds: 2401 }, { endSeconds: null }]),
    { under20: 1, inside20to40: 2, over40: 1, censored: 1 });
});

test('headless runs repeat the same deterministic state and do not invent eliminations at the limit', () => {
  const settings = { id: 'tiny', seed: 7, size: 64, houses: 4, difficulty: 'normal' };
  const a = runGame(settings, 0.01), b = runGame(settings, 0.01);
  assert.equal(a.stateHash, b.stateHash);
  assert.equal(a.endSeconds, null);
  assert.equal(a.winner, null);
  assert.deepEqual(Object.values(a.eliminations), [null, null, null, null]);
});
