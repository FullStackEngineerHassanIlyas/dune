import test from 'node:test';
import assert from 'node:assert/strict';
import { G } from '../src/data/terrain.js';
import { flatWorld, run } from './helpers.mjs';

function world1(credits = 1000) {
  const world = flatWorld(24, 24, G.ROCK);
  const h = world.houses.get('atreides');
  h.credits = credits;
  h.startBuffer = 100000;
  return { world, h };
}

test('selling refunds half the price scaled by health', () => {
  const { world, h } = world1(0);
  const trap = world.spawnStructure('windtrap', 'atreides', 2, 2);
  trap.hp = 100;
  world.issue('atreides', { type: 'sell', structureId: trap.id });
  world.step();
  assert.equal(world.structures.has(trap.id), false);
  assert.equal(h.credits, 75);
  assert.ok(world.events.drain().some((e) => e.type === 'sold' && e.refund === 75 && e.typeId === 'windtrap'));
});

test('only the owner can sell or repair', () => {
  const { world, h } = world1(0);
  const trap = world.spawnStructure('windtrap', 'harkonnen', 2, 2);
  world.issue('atreides', { type: 'sell', structureId: trap.id });
  world.issue('atreides', { type: 'repair', structureId: trap.id });
  world.step();
  assert.ok(world.structures.has(trap.id));
  assert.ok(!trap.repairing);
  assert.equal(h.credits, 0);
});

test('selling a store loses the spice it held, then pays the sale in full', () => {
  const { world, h } = world1();
  h.startBuffer = 0;
  world.spawnStructure('refinery', 'atreides', 2, 2);
  const silo = world.spawnStructure('silo', 'atreides', 6, 2);
  h.credits = 2000;
  world.issue('atreides', { type: 'sell', structureId: silo.id });
  world.step();
  assert.equal(h.credits, 1005 + 75);   // the silo's spice above the Refinery's 1005 is gone; its half price comes back
});

test('selling a building that stores nothing takes no credits: a base without a store keeps every sale', () => {
  const { world, h } = world1(0);
  h.startBuffer = 0;
  const a = world.spawnStructure('windtrap', 'atreides', 2, 2);
  const b = world.spawnStructure('windtrap', 'atreides', 10, 4);
  world.issue('atreides', { type: 'sell', structureId: a.id });
  world.step();
  assert.equal(h.credits, 150);
  world.issue('atreides', { type: 'sell', structureId: b.id });
  world.step();
  assert.equal(h.credits, 300);   // the first sale's money is still there
});

test('cash above full storage survives the sale of a building that stores nothing', () => {
  const { world, h } = world1();
  h.startBuffer = 0;
  world.spawnStructure('refinery', 'atreides', 4, 4);
  const trap = world.spawnStructure('windtrap', 'atreides', 10, 4);
  h.credits = 1005 + 400;   // a cancelled order's refund on top of a full Refinery
  world.issue('atreides', { type: 'sell', structureId: trap.id });
  world.step();
  assert.equal(h.credits, 1405 + 150);
});

test('selling a refinery covered by the starting allowance preserves silo contents and cash', () => {
  const { world, h } = world1();
  h.startBuffer = 3000;
  const refinery = world.spawnStructure('refinery', h.id, 2, 2);
  const silo = world.spawnStructure('silo', h.id, 6, 2);
  const balance = h.startBuffer + silo.type.storage + 75;
  h.credits = balance;
  world.issue(h.id, { type: 'sell', structureId: refinery.id });
  world.step();
  assert.equal(h.credits, balance + refinery.type.cost / 2);
});

test('a sold store never takes more than it could hold', () => {
  const { world, h } = world1();
  h.startBuffer = 0;
  world.spawnStructure('refinery', 'atreides', 2, 2);
  const silo = world.spawnStructure('silo', 'atreides', 6, 2);
  h.credits = 2005 + 600;   // both stores full, and 600 of refunded cash on top
  world.issue('atreides', { type: 'sell', structureId: silo.id });
  world.step();
  assert.equal(h.credits, 2605 - 1000 + 75);   // the Silo's 1000 goes with it; the cash stays
});

test('repair heals in about twelve seconds for 40 % of the price from zero', () => {
  const { world, h } = world1(1000);
  const trap = world.spawnStructure('windtrap', 'atreides', 2, 2);
  trap.hp = 1;
  world.issue('atreides', { type: 'repair', structureId: trap.id });
  run(world, 12.1);
  assert.equal(trap.hp, trap.maxHp);
  assert.equal(trap.repairing, false);
  const spent = 1000 - h.credits;
  assert.ok(Math.abs(spent - 0.4 * 300 * (199 / 200)) < 1, `spent ${spent}`);
  assert.ok(world.events.drain().some((e) => e.type === 'repaired' && e.id === trap.id));
});

test('repair pauses without credits and resumes when they arrive', () => {
  const { world, h } = world1(10);
  const trap = world.spawnStructure('windtrap', 'atreides', 2, 2);
  trap.hp = 50;
  world.issue('atreides', { type: 'repair', structureId: trap.id });
  run(world, 6);
  assert.ok(trap.repairStalled && trap.repairing);
  const stuck = trap.hp;
  run(world, 2);
  assert.equal(trap.hp, stuck);
  h.credits += 500;
  run(world, 10);
  assert.equal(trap.hp, trap.maxHp);
});

test('a second repair command switches repair off', () => {
  const { world } = world1();
  const trap = world.spawnStructure('windtrap', 'atreides', 2, 2);
  trap.hp = 50;
  world.issue('atreides', { type: 'repair', structureId: trap.id });
  world.step();
  world.issue('atreides', { type: 'repair', structureId: trap.id });
  world.step();
  assert.equal(trap.repairing, false);
});

test('selling at full storage still pays in full: a sale is money, not spice', () => {
  const { world, h } = world1(1005);
  h.startBuffer = 0;
  world.spawnStructure('refinery', 'atreides', 4, 4);
  const trap = world.spawnStructure('windtrap', 'atreides', 10, 4);
  world.issue('atreides', { type: 'sell', structureId: trap.id });
  world.step();
  assert.equal(h.credits, 1005 + 150);
  assert.ok(!world.events.drain().some((e) => e.type === 'eva' && e.key === 'storageFull'));
});

test('a base with no Refinery or Silo left can still sell to rebuild one', () => {
  const { world, h } = world1(0);
  h.startBuffer = 0;
  const trap = world.spawnStructure('windtrap', 'atreides', 10, 4);
  world.issue('atreides', { type: 'sell', structureId: trap.id });
  world.step();
  assert.equal(h.credits, 150);
});
