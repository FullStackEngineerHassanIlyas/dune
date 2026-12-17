import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom, memoryStore, byAct } from './campaign-dom.mjs';
import { DEFAULTS } from '../src/core/settings.js';
import { optionsPanel } from '../src/ui/options.js';
import { skirmishPanel, loadSetup, saveSetup, skirmishQuery, cleanSetup } from '../src/ui/skirmish-setup.js';

installDom();

test('changing a slider or a segmented choice keeps the same focused control and updates its notes', () => {
  const settings = { ...DEFAULTS };
  const panel = optionsPanel(settings);
  const input = panel.querySelector('input');
  input.focus();
  for (const value of ['1.25', '1.5']) {
    input.value = value;
    input.dispatch('change');
    assert.equal(panel.querySelector('input'), document.activeElement);
    assert.equal(settings.scrollSpeed, Number(value));
  }
  const modern = panel.querySelectorAll('[data-key="scheme"]')[1];
  modern.focus();
  modern.click();
  assert.equal(panel.querySelectorAll('[data-key="scheme"]')[1], document.activeElement);
  assert.equal(modern.getAttribute('aria-pressed'), 'true');
  assert.match(panel.textContent, /right click gives orders/);
});

test('invalid seeds survive a setup redraw and block Start until corrected or Random is chosen', () => {
  const launches = [];
  const panel = skirmishPanel({ ...DEFAULTS }, { onStart: (q) => launches.push(new URLSearchParams(q)) });
  const seed = panel.querySelector('input');
  for (const value of ['0', '1000000', '5.5']) {
    seed.value = value;
    seed.dispatch('change');
    panel.querySelector('[data-house="ordos"]').click();
    byAct(panel, 'start').click();
    assert.equal(seed.getAttribute('aria-invalid'), 'true');
    assert.equal(document.activeElement, seed);
    assert.equal(launches.length, 0);
  }
  panel.find((el) => el.tagName === 'BUTTON' && el.textContent === 'Random').click();
  byAct(panel, 'start').click();
  assert.ok(Number(launches[0].get('seed')) > 0);
  seed.value = '999999';
  byAct(panel, 'start').click();
  assert.equal(launches[1].get('seed'), '999999');
});

test('adding and removing a rival moves focus to a nearby opponent', () => {
  const panel = skirmishPanel({ ...DEFAULTS }, {});
  byAct(panel, 'add').click();
  assert.equal(document.activeElement, panel.querySelectorAll('select')[1]);
  byAct(panel, 'remove').click();
  assert.equal(document.activeElement, panel.querySelector('select'));
});

test('Small parks the third rival across reloads and sends only two into battle', () => {
  const store = memoryStore();
  const opponents = ['ordos', 'harkonnen', 'sardaukar'].map(house => ({ house, difficulty: 'hard' }));
  saveSetup({ size: 48, opponents }, store);
  const small = loadSetup(store);
  assert.deepEqual(small.opponents, opponents.slice(0, 2));
  assert.equal(new URLSearchParams(skirmishQuery(small)).get('opponents'), 'ordos:hard,harkonnen:hard');
  assert.deepEqual(cleanSetup({ ...small, size: 64 }).opponents, opponents);
  const removed = cleanSetup({ ...small, opponents: small.opponents.slice(1) });
  assert.deepEqual(cleanSetup({ ...removed, size: 64 }).opponents, opponents.slice(1));
});
