import test from 'node:test';
import assert from 'node:assert/strict';
import { setupSkirmish } from '../src/game/setup.js';
import { Selection } from '../src/input/selection.js';
import { openingStep, OpeningGuide } from '../src/ui/opening-guide.js';
import { DEFAULTS } from '../src/core/settings.js';
import { installDom, FakeEl, memoryStore } from './campaign-dom.mjs';
import { flatWorld } from './helpers.mjs';
import { G } from '../src/data/terrain.js';

test('the opening guide follows deployment, building and placement through the first Refinery', () => {
  const { world, house } = setupSkirmish();
  const selection = new Selection();
  const step = () => openingStep(world, house, selection);
  const mcv = step().unit;
  assert.equal(mcv.typeId, 'mcv');
  selection.set([mcv.id]);
  assert.match(step().text, /Press D/);
  world.issue(house, { type: 'deploy', ids: selection.list() });
  world.step();
  assert.equal(step().type, 'windtrap');
  world.issue(house, { type: 'build', typeId: 'windtrap' });
  world.step();
  assert.equal(step(), null);
  for (let i = 0; i < 1200; i++) world.step();
  assert.match(step().text, /place it/);
  const base = flatWorld(32, 32, G.ROCK);
  base.spawnStructure('constructionYard', house, 4, 4);
  base.spawnStructure('windtrap', house, 8, 4);
  assert.equal(openingStep(base, house, selection).type, 'refinery');
  base.spawnStructure('refinery', house, 12, 4);
  assert.equal(openingStep(base, house, selection).complete, true);
});

test('a selected MCV on sand gets a move hint and skipping is remembered', () => {
  const root = installDom();
  globalThis.localStorage = memoryStore();
  const world = flatWorld(32, 32, G.SAND), house = 'atreides', selection = new Selection();
  const unit = world.spawnUnit('mcv', house, 4, 4);
  selection.set([unit.id]);
  const settings = { ...DEFAULTS };
  const guide = new OpeningGuide({ world, house, selection, settings, hud: { root }, sidebar: { el: new FakeEl('div') } });
  guide.update();
  assert.match(guide.label.textContent, /clear rock/);
  guide.bar.querySelector('button').click();
  assert.equal(guide.bar.hidden, true);
  assert.equal(JSON.parse(globalThis.localStorage.data['dune2-3d.settings']).openingGuide, false);
});

test('the MCV marker follows the camera, hides on pause and yields to the Deploy hint', () => {
  const root = installDom();
  const { world, house } = setupSkirmish();
  const selection = new Selection(), settings = { ...DEFAULTS };
  const view = { world, house, selection, settings, hud: { root }, sidebar: { el: new FakeEl('div') },
    positionOf: u => u, project: () => ({ visible: true, x: 100, y: 120 }) };
  const guide = new OpeningGuide(view);
  guide.update();
  assert.equal(guide.marker.hidden, false);
  view.project = () => ({ visible: false });
  guide.update();
  assert.equal(guide.marker.hidden, true);
  view.paused = true;
  guide.update();
  assert.equal(guide.bar.hidden, true);
  view.paused = false;
  selection.set([openingStep(world, house, selection).unit.id]);
  guide.update();
  assert.equal(guide.marker.hidden, true);
  assert.match(guide.label.textContent, /Press D/);
});
