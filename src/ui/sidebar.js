// C&C sidebar (spec §5.6, §5.7): rolling credits with a storage gauge, the radar slot, a vertical
// power bar, Repair and Sell toggles, the Palace weapon (a charging clock; click, then aim) and two build strips (structures | units) — factory upgrades close the structure strip — with model icons,
// clock-wipe progress, READY / ON HOLD and queue badges, scroll arrows and a tooltip. Left click
// builds, resumes or (when READY) starts placement; right click holds, then cancels with a refund;
// Shift + left click queues five. The tooltip (tooltip.js) opens when the pointer rests on an icon or the keyboard
// focuses one, and keeps up with what it describes.
// Above it all, the Menu and full screen buttons.
import { rollCredits, clock, badgeOf, wipeOf } from './sidebar-model.js';
import { BuildTooltip } from './tooltip.js';

const SLOT = 92;   // icon height plus gap (px)

export class Sidebar {
  constructor(root, { iconFor, onCommand, onPlace, onTool, onSpecial = () => {}, onMenu = () => {}, onFullscreen = () => {} }) {
    Object.assign(this, { iconFor, onCommand, onPlace, onTool, onSpecial });
    const el = (this.el = document.createElement('div'));
    el.className = 'sidebar';
    el.innerHTML = `
      <div class="sb-top"><button class="sb-menu" title="Menu (Esc)">Menu</button><button class="sb-full" title="Full screen (Alt + Enter)" aria-label="Full screen">&#x26F6;</button></div>
      <div class="sb-credits"><span class="sb-label">Credits</span><span class="sb-digits">0</span><div class="sb-storage"><i></i></div></div>
      <div class="sb-radar"></div>
      <div class="sb-tools"><button class="sb-tool" data-tool="repair">Repair</button><button class="sb-tool" data-tool="sell">Sell</button></div>
      <button class="sb-item sb-weapon" hidden><img alt="" draggable="false"><span class="sb-state"></span></button>
      <div class="sb-body">
        <div class="sb-power"><div class="sb-power-fill"></div><div class="sb-power-use"></div></div>
        <div class="sb-strip" data-strip="structures"><button class="sb-arrow" data-dir="-1">&#9650;</button><div class="sb-slots"><div class="sb-list"></div></div><button class="sb-arrow" data-dir="1">&#9660;</button></div>
        <div class="sb-strip" data-strip="units"><button class="sb-arrow" data-dir="-1">&#9650;</button><div class="sb-slots"><div class="sb-list"></div></div><button class="sb-arrow" data-dir="1">&#9660;</button></div>
      </div>`;
    root.appendChild(el);
    this.digits = el.querySelector('.sb-digits');
    this.storageBar = el.querySelector('.sb-storage i');
    this.radarEl = el.querySelector('.sb-radar');
    this.power = el.querySelector('.sb-power');
    this.powerFill = el.querySelector('.sb-power-fill');
    this.powerUse = el.querySelector('.sb-power-use');
    this.tooltip = new BuildTooltip(el);
    this.weapon = el.querySelector('.sb-weapon');
    this.weaponImg = this.weapon.querySelector('img');
    this.weaponState = this.weapon.querySelector('.sb-state');
    this.weapon.addEventListener('click', () => {
      const item = this.weapon.item;
      if (item?.ready) this.onSpecial(item);
      else if (item) this.onCommand({ type: 'palace' });   // still charging: the Palace says it is not ready
    });
    this.hoverable(this.weapon);
    this.strips = {};
    for (const node of el.querySelectorAll('.sb-strip')) {
      const strip = { el: node, list: node.querySelector('.sb-list'), slots: node.querySelector('.sb-slots'), offset: 0, key: null, buttons: new Map() };
      this.strips[node.dataset.strip] = strip;
      for (const a of node.querySelectorAll('.sb-arrow')) a.addEventListener('click', () => this.scroll(strip, Number(a.dataset.dir)));
      strip.slots.addEventListener('scroll', () => { if (strip.slots.scrollTop) strip.slots.scrollTop = 0; });   // the strip moves by its offset alone: focus must not scroll the box under it
      node.addEventListener('wheel', (e) => { e.preventDefault(); this.scroll(strip, Math.sign(e.deltaY)); }, { passive: false });
    }
    for (const b of el.querySelectorAll('.sb-tool')) b.addEventListener('click', () => this.onTool(b.dataset.tool));
    el.querySelector('.sb-menu').addEventListener('click', () => onMenu());
    el.querySelector('.sb-full').addEventListener('click', () => onFullscreen());
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.tooltip.leave(); });   // a tooltip can always be dismissed
    this.shown = null;
  }

  setTool(kind) {
    for (const b of this.el.querySelectorAll('.sb-tool')) b.classList.toggle('active', b.dataset.tool === kind);
    this.weapon.classList.toggle('aiming', kind === 'palace');
  }

  update(model, dt) {
    this.shown = this.shown === null ? model.credits : rollCredits(this.shown, model.credits, dt);
    const text = String(Math.floor(this.shown));
    if (this.digits.textContent !== text) this.digits.textContent = text;
    this.storageBar.style.width = `${Math.min(100, (model.credits / Math.max(1, model.storage)) * 100).toFixed(1)}%`;
    const { produced, used, level } = model.power;
    const scale = Math.max(produced, used, 100) * 1.25;
    this.powerFill.style.height = `${((produced / scale) * 100).toFixed(1)}%`;
    this.powerUse.style.bottom = `${((used / scale) * 100).toFixed(1)}%`;
    if (this.powerFill.dataset.level !== level) this.powerFill.dataset.level = level;
    const supply = level !== 'ok' && produced === used ? `<${used}` : produced;
    this.power.title = `Power ${supply} / ${used}`;
    this.fill(this.strips.structures, model.structures);
    this.fill(this.strips.units, model.units);
    this.showSpecial(model.special);
    this.tooltip.describe = model.describe;
    this.tooltip.frame(model.power);   // prices, stock and clocks change under the pointer
  }

  /** The pointer resting on an icon, or the keyboard reaching it, opens its tooltip; a strip scrolls to a focused icon. */
  hoverable(b, strip = null) {
    b.addEventListener('pointerenter', () => this.tooltip.hover(b));
    b.addEventListener('pointerleave', () => this.tooltip.leave(b));
    b.addEventListener('focus', () => {
      if (strip) this.reveal(strip, b);
      if (b.matches(':focus-visible')) this.tooltip.hover(b, true);
    });
    b.addEventListener('blur', () => this.tooltip.leave(b));
  }

  fill(strip, items) {
    const key = items.map((i) => i.icon).join(',');   // an upgrade that levels up gets its new icon
    if (key !== strip.key) {   // rebuild only when the set of buildable items changes
      strip.key = key;
      strip.list.textContent = '';
      strip.buttons.clear();
      for (const item of items) strip.list.appendChild(this.makeButton(strip, item));
      this.scroll(strip, 0);
      const a = this.tooltip.anchor;
      if (a && !a.isConnected) this.tooltip.reanchor(strip.buttons.get(a.dataset.type));   // e.g. an upgrade that went up a level
    }
    for (const item of items) {
      const b = strip.buttons.get(item.typeId);
      b.item = item;
      const cls = `sb-item state-${item.state}${item.starved ? ' starved' : ''}`;
      if (b.className !== cls) b.className = cls;
      const p = wipeOf(item);   // building, on hold, or set aside by an upgrade: as far as it got
      if (b.style.getPropertyValue('--p') !== p) b.style.setProperty('--p', p);
      const label = item.state === 'ready' ? 'READY' : item.state === 'hold' ? 'ON HOLD' : '';
      if (b.stateEl.textContent !== label) b.stateEl.textContent = label;
      const count = badgeOf(item);
      if (b.countEl.textContent !== count) b.countEl.textContent = count;
    }
  }

  makeButton(strip, item) {
    const b = document.createElement('button');
    b.dataset.type = item.typeId;
    b.item = item;
    const img = new Image();
    img.src = this.iconFor(item.icon);
    img.alt = item.name;
    img.draggable = false;
    b.stateEl = document.createElement('span');
    b.stateEl.className = 'sb-state';
    b.countEl = document.createElement('span');
    b.countEl.className = 'sb-count';
    b.append(img, b.stateEl, b.countEl);
    b.addEventListener('click', (e) => this.leftClick(b.item, e.shiftKey));
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); this.onCommand(b.item.cancel ?? { type: 'hold', typeId: b.item.typeId }); });
    this.hoverable(b, strip);
    strip.buttons.set(item.typeId, b);
    return b;
  }

  leftClick(item, shift) {
    if (item.line === 'structure' && item.state === 'ready') { this.onPlace(item.typeId); return; }
    if (item.order) { this.onCommand({ ...item.order, count: shift ? 5 : 1 }); return; }   // Starport wares
    this.onCommand({ type: 'build', typeId: item.typeId, count: shift ? 5 : 1 });
  }

  showSpecial(sp) {
    const b = this.weapon;
    b.hidden = !sp;
    b.item = sp;
    if (!sp) return;
    if (b.dataset.icon !== sp.icon) { b.dataset.icon = sp.icon; this.weaponImg.src = this.iconFor(sp.icon); this.weaponImg.alt = sp.name; }
    b.classList.toggle('state-ready', sp.ready);
    b.classList.toggle('state-building', !sp.ready);
    const p = sp.ready ? '1' : sp.progress.toFixed(3);
    if (b.style.getPropertyValue('--p') !== p) b.style.setProperty('--p', p);
    const label = sp.ready ? 'READY' : clock(sp.seconds);
    if (this.weaponState.textContent !== label) this.weaponState.textContent = label;
  }

  /** How many icons the strip shows at once. */
  visible(strip) { return Math.max(1, Math.floor((strip.slots.clientHeight + 4) / SLOT)); }

  scroll(strip, dir) {
    const max = Math.max(0, strip.buttons.size - this.visible(strip));
    strip.offset = Math.max(0, Math.min(max, strip.offset + dir));
    strip.slots.scrollTop = 0;
    strip.list.style.transform = `translateY(${-strip.offset * SLOT}px)`;
    this.tooltip?.track();   // the icon under the card slides: the card follows
  }

  /** Scrolls the strip just far enough to show icon `b` (Tab reaching one out of view). */
  reveal(strip, b) {
    const i = [...strip.buttons.values()].indexOf(b), visible = this.visible(strip);
    if (i < 0) return;
    if (i < strip.offset) this.scroll(strip, i - strip.offset);
    else if (i >= strip.offset + visible) this.scroll(strip, i - visible + 1 - strip.offset);
  }
}
