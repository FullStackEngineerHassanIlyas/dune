// Pure view-model of the C&C sidebar (spec §4.4, §5.6): credits and storage, the power bar's level,
// radar availability, the Palace weapon with its charge and the two build strips — structures and factory upgrades, then the units of every line — with each
// icon's state, progress and queue count, and `describe(item)` for an icon's tooltip (tooltip-model.js), which the
// sidebar calls only while the pointer rests on one. It reads the world and never changes it.
import { STRUCTURES } from '../data/structures.js';
import { UNITS } from '../data/units.js';
import { STARPORT, PALACE } from '../data/tuning.js';
import { buildOptions, lineOfItem, upgradeTarget, upgradeLevel, upgradeResult, upgradeCost, upgradeUnlocks, itemCost } from '../sim/tech.js';
import { computePower, builtStorage, radarOnline } from '../sim/economy.js';
import { starportOf } from '../sim/starport.js';
import { palaceOf, palaceWeapon, palaceRecharge } from '../sim/palace.js';
import { itemSeconds } from '../sim/production.js';
import { tooltipModel, clock } from './tooltip-model.js';

export { clock };

const UNIT_LINES = ['infantry', 'heavy', 'air'];

/** The level follows the unrounded ratio the simulation decides low power (radar, warning) by; the rounded numbers shown can read equal while it is short. */
export function powerLevel({ ratio }) {
  if (ratio >= 1) return 'ok';
  return ratio < 0.5 ? 'critical' : 'low';
}

/** The yard takes one structure at a time; an upgrade sets aside one under construction (production.js), so
 *  only a structure waiting to be placed, another upgrade or an item already set aside keeps it from the yard. */
const yardBusy = (l, upgrade) => (upgrade ? !!l.current && (!!l.current.upgrade || l.current.state === 'ready' || l.current.progress >= 1 || !!l.aside) : !!l.current || l.queue.length > 0);

function itemState(l, typeId, line, upgrade = false) {
  const cur = l.current;
  const queued = l.queue.reduce((n, t) => n + (t === typeId ? 1 : 0), 0);
  if (cur?.typeId === typeId) return { state: cur.state, progress: cur.progress, count: queued + 1, starved: cur.starved };
  if (l.aside?.typeId === typeId) return { state: 'queued', progress: l.aside.progress, count: queued, starved: false, note: 'Set aside: resumes after the upgrade' };   // sim/production.js
  if (queued) return { state: 'queued', progress: 0, count: queued, starved: false };
  return { state: line === 'structure' && yardBusy(l, upgrade) ? 'locked' : 'idle', progress: 0, count: 0, starved: false };
}

/** The Palace weapon (spec §4.7): what it is, how far it has charged, whether it needs a target. */
function specialOf(world, houseId) {
  const s = palaceOf(world, houseId), weapon = palaceWeapon(houseId), full = palaceRecharge(world, houseId);   // the Sega pace in a campaign
  if (!s || !full) return null;
  const left = Math.max(0, s.readyAt - world.time);
  return { weapon, icon: `palace:${weapon}`, name: PALACE.names[weapon], ready: left === 0, progress: 1 - left / full, seconds: Math.ceil(left), aim: weapon !== 'saboteur' };
}

/** item → its tooltip (tooltip-model.js), one function per world and house so a frame allocates none. */
const describers = new WeakMap();
function describer(world, houseId) {
  let byHouse = describers.get(world);
  if (!byHouse) describers.set(world, (byHouse = new Map()));
  let fn = byHouse.get(houseId);
  if (!fn) byHouse.set(houseId, (fn = (item) => tooltipModel(world, houseId, item)));
  return fn;
}

export function sidebarModel(world, houseId) {
  const house = world.houses.get(houseId);
  const options = buildOptions(world, houseId);
  const entry = (line) => (typeId) => {
    const t = STRUCTURES[typeId] ?? UNITS[typeId];
    return { typeId, line, icon: typeId, name: t.name, cost: itemCost(house, typeId), seconds: Math.round(itemSeconds(typeId)), ...itemState(house.lines[line], typeId, line) };
  };
  const upgrade = (typeId) => {
    const target = upgradeTarget(typeId), line = lineOfItem(typeId);
    const cur = house.lines[line].current?.typeId === typeId ? house.lines[line].current : null;
    const level = cur?.level ?? upgradeResult(house, target);
    const opens = upgradeUnlocks(house, target, upgradeLevel(house, target), level);
    return {
      typeId, line, icon: `${typeId}:${level}`, name: `${STRUCTURES[target].name} upgrade`, cost: cur?.cost ?? upgradeCost(house, target),
      seconds: Math.round(itemSeconds(typeId)), note: `Level ${level}${opens.length ? ` — unlocks ${opens.join(', ')}` : ''}`,
      ...itemState(house.lines[line], typeId, line, true),
    };
  };
  const m = house.starport, open = m && starportOf(world, houseId);
  const ware = (t) => {
    const b = m.batch, ordered = b ? b.items.filter((i) => i.typeId === t).length : 0;
    const locked = m.stock[t] <= 0 || !!b?.landed || (b && b.items.length >= STARPORT.load);
    const eta = b && !b.landed ? ` · Frigate in ${Math.max(0, Math.ceil(b.landAt - world.time))} s` : '';
    return {
      typeId: `starport:${t}`, line: 'starport', icon: `starport:${t}`, name: UNITS[t].name, cost: m.price[t], seconds: STARPORT.delivery,
      note: `Starport · ${m.stock[t]} in stock${eta}`, state: locked ? 'locked' : ordered ? 'queued' : 'idle', progress: 0, count: ordered, starved: false,
      order: { type: 'starportOrder', typeId: t }, cancel: { type: 'starportCancel', typeId: t },
    };
  };
  const power = computePower(world, houseId);
  const radar = radarOnline(world, houseId);
  return {
    credits: Math.floor(house.credits),
    storage: Math.max(builtStorage(world, houseId), house.startBuffer ?? 0),
    power: { ...power, level: powerLevel(power) },
    radar,
    radarHint: radar ? '' : house.techLevel < STRUCTURES.outpost.tech ? 'Unavailable at this tech level'
      : house.power.ratio < 1 ? 'Low power · check Wind Traps' : 'Build a Radar Outpost',
    special: specialOf(world, houseId),
    structures: [...options.structure.map(entry('structure')), ...options.upgrades.map(upgrade)],
    units: [...UNIT_LINES.flatMap((line) => options[line].map(entry(line))), ...(open ? Object.keys(m.stock).map(ware) : [])],
    describe: describer(world, houseId),
  };
}

/** Rolling credits counter (C&C): moves towards the target and settles in about a second. */
export function rollCredits(shown, target, dt) {
  const diff = target - shown;
  const step = Math.max(300, Math.abs(diff) * 4) * dt;
  return Math.abs(diff) <= step ? target : shown + Math.sign(diff) * step;
}

/**
 * The number in an icon's corner: how many more are on order beyond the one in work; every one of an item only on
 * order. Never on an upgrade: there is only ever one, and its icon wears its level in that corner.
 */
export const badgeOf = (item) => (!item.typeId?.startsWith('upgrade:') && item.count > (item.order || item.state === 'queued' ? 0 : 1) ? String(item.count) : '');

/** How far round an icon's clock has come: the item in work, or the one an upgrade set aside; a full face otherwise. */
export const wipeOf = (item) => (item.state === 'building' || item.state === 'hold' || (item.state === 'queued' && item.progress > 0) ? item.progress.toFixed(3) : '1');
