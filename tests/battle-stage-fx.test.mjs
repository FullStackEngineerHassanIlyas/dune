import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { G } from '../src/data/terrain.js';
import { flatWorld } from './helpers.mjs';
import { killUnit, destroyStructure } from '../src/sim/combat.js';
import { updateFog } from '../src/sim/fog.js';

// The terrain paints its textures on 2D canvases: under Node a stand-in context takes every call.
const fakeContext = () => new Proxy({}, {
  get(t, k) {
    if (k in t) return t[k];
    if (k === 'createImageData') return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
    return typeof k === 'string' && k.startsWith('create') ? () => ({ addColorStop() {} }) : () => {};
  },
});
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext() { return (this.ctx ??= fakeContext()); } }) };
const { BattleStage } = await import('../src/game/battle-stage.js');

/** A battle on rock with a strip of sand, its decal map swapped for one that records every mark. */
function stage() {
  const world = flatWorld(24, 24, G.ROCK);
  for (let x = 0; x < 24; x++) world.map.ground[world.map.idx(x, 20)] = G.SAND;
  const s = new BattleStage({ world, scene: new THREE.Scene(), quality: { particles: 4000, flashLights: 0 }, rig: { target: new THREE.Vector3(12, 0, 12), distance: 16 } });
  const marks = [];
  s.terrain.decals = {
    mark: (x, y, kind, surface, scale) => marks.push({ what: 'mark', x, y, kind, surface, scale }),
    pock: (x, y, surface) => marks.push({ what: 'pock', x, y, surface }),
    blast: (x, y, radius, surface) => marks.push({ what: 'blast', x, y, radius, surface }),
    stamp: (kind, x, y) => marks.push({ what: kind, x, y }),
    track() {}, flush() {},
  };
  s.catchingUp = false;
  return { world, s, marks, particles: () => s.effects.glow.n + s.effects.smoke.n };
}

test('every ground impact marks the terrain by weapon and surface; air bursts and gas leave nothing', () => {
  const { s, marks } = stage();
  s.onEvent({ type: 'impact', weapon: 'mg', projectile: 'bullet', x: 5.5, y: 5.5, hit: false, alt: 0 });
  s.onEvent({ type: 'impact', weapon: 'cannon', projectile: 'shell', x: 8.5, y: 20.5, hit: false, alt: 0 });
  s.onEvent({ type: 'impact', weapon: 'miniRocket', projectile: 'rocket', x: 10.5, y: 10.5, hit: false, alt: 0 });
  assert.deepEqual(marks.map((m) => [m.kind, m.surface]), [['bullet', 'rock'], ['shell', 'sand'], ['rocket', 'rock']]);
  assert.ok(marks[2].scale < 1, 'a mini-rocket marks smaller');
  assert.ok(Math.hypot(marks[0].x - 5.5, marks[0].y - 5.5) <= 0.3, 'a gun\'s mark lands close to its aim');
  marks.length = 0;
  s.onEvent({ type: 'impact', weapon: 'rocket', projectile: 'rocket', x: 3, y: 3, hit: true, alt: 1.2 });
  s.onEvent({ type: 'impact', weapon: 'gasRocket', projectile: 'gas', x: 3, y: 3, hit: false, alt: 0 });
  assert.equal(marks.length, 0);
});

test('explosions leave a blast crater sized by the explosion, none in the air', () => {
  const { s, marks, particles } = stage();
  s.onEvent({ type: 'explosion', x: 6, y: 6, size: 'large' });
  s.onEvent({ type: 'explosion', x: 9, y: 20.5, size: 'small' });
  s.onEvent({ type: 'explosion', x: 12, y: 12, size: 'small', alt: 1.6 });
  assert.deepEqual(marks.map((m) => [m.what, m.surface]), [['blast', 'rock'], ['blast', 'sand']]);
  assert.ok(marks[0].radius > marks[1].radius);
  assert.ok(particles() > 50, 'and fire, dirt and smoke');
});

test('a hit on a vehicle throws sparks and only sometimes marks the ground beside it', () => {
  const { world, s, marks, particles } = stage();
  const tank = world.spawnUnit('combatTank', 'atreides', 6, 6);
  for (let k = 0; k < 40; k++) s.onEvent({ type: 'impact', weapon: 'mg', projectile: 'bullet', x: tank.x, y: tank.y, hit: true, alt: 0 });
  assert.ok(particles() > 40, 'sparks');
  assert.ok(marks.length > 0 && marks.length < 30, `near misses now and then (${marks.length} of 40)`);
  for (const m of marks) assert.ok(m.what === 'pock' && Math.hypot(m.x - tank.x, m.y - tank.y) >= 0.29, 'beside the tank, not under it');
});

test('a rocket launch throws backblast behind its launcher; catching up draws no fireworks but keeps the marks', () => {
  const { world, s, marks, particles } = stage();
  const launcher = world.spawnUnit('missileTank', 'harkonnen', 10, 10);
  s.onEvent({ type: 'fired', id: launcher.id, kind: 'unit', house: 'harkonnen', weapon: 'rocket', projectile: 'rocket', x: launcher.x, y: launcher.y, tx: launcher.x + 6, ty: launcher.y });
  let behind = 0, n = s.effects.smoke.n;
  for (let i = 0; i < n; i++) if (s.effects.smoke.vel[i * 3] < 0) behind++;
  assert.ok(n >= 6 && behind / n > 0.7, 'smoke thrown back');
  const before = particles();
  s.catchingUp = true;
  s.onEvent({ type: 'impact', weapon: 'rocket', projectile: 'rocket', x: 4.5, y: 4.5, hit: false, alt: 0 });
  assert.equal(particles(), before, 'no fireworks');
  assert.equal(marks.length, 1, 'but the crater');
});

test('a Carryall shot down with its load: the load falls and crashes as a wreck too, not vanishing in the air', () => {
  const { world, s } = stage();
  const carryall = world.spawnUnit('carryall', 'atreides', 10, 10);
  const load = world.spawnUnit('combatTank', 'atreides', 10, 10, { inside: carryall.id });   // on its way to repairs
  carryall.alt = 1.6;
  carryall.cargo = load.id;
  load.alt = 1.18;
  s.sync(1, 0.016, 0);
  killUnit(world, carryall);
  const events = world.events.drain();
  for (const e of events) s.onEvent(e);
  const wrecks = s.destruction.wrecks.list;
  assert.deepEqual(wrecks.map((w) => w.model.def.name).sort(), ['carryallWreck', 'combatTankWreck']);
  assert.ok(wrecks.every((w) => w.fall), 'both falling');
  const blasts = events.filter((e) => e.type === 'explosion');
  assert.ok(blasts.length === 2 && blasts.every((e) => e.alt > 0.5), 'both blow up in the air, not one of them on the sand below');
});

test('a building destroyed under the shroud shows no rubble until the viewer has explored its ground', () => {
  const world = flatWorld(24, 24, G.ROCK);
  world.spawnUnit('trike', 'atreides', 2, 2);
  const trap = world.spawnStructure('windtrap', 'harkonnen', 18, 18);
  const s = new BattleStage({ world, scene: new THREE.Scene(), quality: { particles: 4000, flashLights: 0 }, viewer: 'atreides', rig: { target: new THREE.Vector3(12, 0, 12), distance: 16 } });
  s.catchingUp = false;
  updateFog(world);
  s.sync(1, 0.016, 0);
  destroyStructure(world, trap);
  for (const e of world.events.drain()) s.onEvent(e);
  s.sync(1, 0.016, 16);
  assert.equal(s.destruction.rubble.used, 0, 'nothing drawn over the black');
  world.spawnUnit('trike', 'atreides', 19, 17);
  updateFog(world);
  s.sync(1, 0.016, 32);
  assert.ok(s.destruction.rubble.used > 0, 'the ruins are there once explored');
});

test('a building the viewer could see, though only part of its ground was explored, leaves its rubble at once', () => {
  const world = flatWorld(24, 24, G.ROCK);
  world.visibility = 'shroud';   // the original sight, so the trike sees only the refinery's west end
  world.spawnUnit('trike', 'atreides', 16, 18);   // sees the refinery's west end, not its east
  const refinery = world.spawnStructure('refinery', 'harkonnen', 18, 18);
  const s = new BattleStage({ world, scene: new THREE.Scene(), quality: { particles: 4000, flashLights: 0 }, viewer: 'atreides', rig: { target: new THREE.Vector3(12, 0, 12), distance: 16 } });
  s.catchingUp = false;
  updateFog(world);
  s.sync(1, 0.016, 0);
  assert.ok(s.structureViews.shows(refinery.id) && !s.destruction.uncovered(refinery), 'drawn whole, half over the black');
  destroyStructure(world, refinery);
  for (const e of world.events.drain()) s.onEvent(e);
  assert.ok(s.destruction.rubble.used > 0, 'its ruins drawn as whole as the building was');
});

test('concrete laid over old ruins clears the rubble there', () => {
  const { s } = stage();
  s.onEvent({ type: 'structureDestroyed', id: 99, typeId: 'windtrap', house: 'ordos', x: 6, y: 6, w: 2, h: 2 });
  assert.ok(s.destruction.rubble.used > 0);
  s.onEvent({ type: 'concretePlaced', house: 'ordos', x: 6, y: 6, w: 2, h: 2 });
  const m = new THREE.Matrix4(), sc = new THREE.Vector3();
  for (let i = 0; i < s.destruction.rubble.used; i++) { s.destruction.rubble.mesh.getMatrixAt(i, m); assert.equal(sc.setFromMatrixScale(m).y, 0); }
});

test('a paused battle (no time passing) stands still: shots in flight do not pile up tracers and smoke', () => {
  const { world, s, particles } = stage();
  world.projectiles.set(1, { id: 1, projectile: 'bullet', weapon: 'mg', house: 'atreides', x: 6, y: 6, px: 5.5, py: 6, sx: 4, sy: 6, tx: 9, ty: 6, speed: 15 });
  world.projectiles.set(2, { id: 2, projectile: 'rocket', weapon: 'rocket', house: 'atreides', x: 6, y: 9, px: 5.5, py: 9, sx: 4, sy: 9, tx: 12, ty: 9, speed: 12.5 });
  s.onEvent({ type: 'unitDestroyed', id: 77, typeId: 'combatTank', house: 'ordos', x: 12.5, y: 12.5, cause: 'destroyed' });
  s.sync(1, 0.016, 0);
  const n = particles(), wreck = s.destruction.wrecks.list[0], age = wreck.age;
  for (let k = 0; k < 300; k++) s.sync(1, 0, 16);   // five seconds of a paused game
  assert.ok(particles() <= n, `${particles()} particles, from ${n}: a glowing heap over every shot`);
  assert.equal(wreck.age, age);
});

test('a cue reaches the sound engine with its place; the interface has none', () => {
  const { s } = stage();
  const calls = [];
  s.viewer = 'atreides';
  s.sound = { play: (id, { x = null, z = null, volume = 1, rate = 1 } = {}) => calls.push([id, x, z, volume, rate]) };
  s.onEvent({ type: 'fired', kind: 'structure', id: 0, house: 'harkonnen', weapon: 'cannon', projectile: 'shell', x: 5, y: 6, tx: 9, ty: 6 });
  s.onEvent({ type: 'sold', house: 'atreides', id: 3 });
  assert.deepEqual(calls, [['cannon', 5, 6, 1, 1], ['sell', null, null, 1, 1]]);
});

test('a paused battle (no time passing) holds its effects: shots in flight lay no new traces', () => {
  const { world, s } = stage();
  const a = world.spawnUnit('combatTank', 'atreides', 4, 10);
  const b = world.spawnUnit('combatTank', 'harkonnen', 9, 10);
  world.issue('atreides', { type: 'attack', ids: [a.id], targetKind: 'unit', targetId: b.id });
  for (let i = 0; i < 400 && !world.projectiles.size; i++) world.step();
  assert.ok(world.projectiles.size > 0, 'a shell in flight');
  s.sync(1, 1 / 60, 1000);
  const glow = s.effects.glow.n;
  for (let k = 0; k < 120; k++) s.sync(1, 0, 1000);   // two seconds under the game menu
  assert.ok(s.effects.glow.n <= glow, `tracers piled up on the frozen shell: ${glow} → ${s.effects.glow.n}`);
});

test('a shot that hits a sandworm throws sand, not metal sparks', () => {
  const { world, s } = stage();
  const worm = world.spawnUnit('sandworm', 'atreides', 8, 8);
  worm.x = 8.4; worm.y = 8.4;   // up out of the sand: it holds no tile, so the map has no unit there
  const tank = world.spawnUnit('combatTank', 'harkonnen', 14, 14);
  assert.equal(s.struckMetal(8.4, 8.4), false, 'a worm is no metal');
  assert.equal(s.struckMetal(tank.x, tank.y), true, 'a tank still is');
  assert.equal(s.struckMetal(3.5, 3.5), true, 'a hit on nothing the map shows keeps the old answer');
});

test('tank and emplacement kick back and settle without moving their simulation positions', () => {
  const { world, s } = stage();
  const tank = world.spawnUnit('combatTank', 'atreides', 4, 10, { heading: 0 });
  const gun = world.spawnStructure('turret', 'atreides', 5, 7);
  s.prime(0);
  for (const source of [tank, gun]) {
    s.onEvent({ type: 'fired', kind: source.kind, id: source.id, x: source.x, y: source.y,
      tx: 10, ty: source.y, projectile: 'shell', weapon: source === tank ? 'cannon' : 'turretGun' });
  }
  s.sync(1, 0.02, 20);
  const a = s.unitViews.views.get(tank.id).handles[0], b = s.structureViews.views.get(gun.id).handles[0];
  assert.ok(a.params.barrel < 0 && b.params.barrel < 0);
  assert.ok(a.matrix.elements[12] < tank.x);
  assert.equal(tank.x, 4.5);
  s.sync(1, 0.3, 320);
  assert.ok(a.params.barrel === 0 && b.params.barrel === 0);
  assert.equal(a.matrix.elements[12], tank.x);
  s.dispose();
});
