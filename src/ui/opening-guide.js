// Optional first skirmish hints. Read the player's own units and production line, never issue an order.
import { deploySpot } from '../sim/deploy.js';
import { h } from './dom.js';
import { changeSetting } from './options.js';

export function openingStep(world, house, selection) {
  let yard = false, power = false;
  for (const s of world.structures.values()) {
    if (s.house !== house) continue;
    if (s.typeId === 'refinery') return { complete: true };
    if (s.typeId === 'constructionYard') yard = true;
    if (s.typeId === 'windtrap') power = true;
  }
  if (!yard) {
    for (const u of world.units.values()) {
      if (u.house !== house || u.typeId !== 'mcv' || u.inside) continue;
      if (!selection.has(u.id)) return { unit: u, text: 'Select your MCV to start a base.' };
      return { text: deploySpot(world, u) ? 'Press D to deploy your Construction Yard.' : 'Move the MCV to clear rock before deploying.' };
    }
    return null;
  }
  const item = world.houses.get(house).lines.structure.current;
  const type = power ? 'refinery' : 'windtrap';
  const name = power ? 'Spice Refinery' : 'Wind Trap';
  if (!item) return { type, text: `Build a ${name} from the sidebar.` };
  if (item.typeId !== type) return null;
  if (item.state === 'hold') return { type, text: `Select the ${name} to resume construction.` };
  if (item.state === 'ready') return { type, text: `Select the ${name} and place it on rock beside your base.` };
  return null;
}

export class OpeningGuide {
  constructor(view) {
    this.view = view;
    this.label = h('span', { role: 'status' });
    this.bar = h('div', { class: 'opening-guide', hidden: true }, this.label,
      h('button', { type: 'button', onclick: () => this.finish() }, 'Skip guide'));
    this.marker = h('div', { class: 'mcv-marker', hidden: true, 'aria-hidden': 'true' });
    view.hud.root.append(this.bar, this.marker);
  }

  finish() {
    changeSetting(this.view.settings, 'openingGuide', false);
    this.show(null);
  }

  show(step) {
    if (this.bar.hidden !== !step) this.bar.hidden = !step;
    if (!step?.unit && !this.marker.hidden) this.marker.hidden = true;
    const { sidebar, positionOf, project } = this.view;
    if (this.type !== step?.type) {
      this.type = step?.type;
      sidebar.el.dataset.guide = this.type ?? '';
    }
    if (!step) return;
    if (this.label.textContent !== step.text) this.label.textContent = step.text;
    if (step.unit) {
      const p = positionOf(step.unit);
      const screen = project(p.x, p.z, 0.5);
      if (this.marker.hidden !== !screen.visible) this.marker.hidden = !screen.visible;
      if (!screen.visible) return;
      this.marker.style.transform = `translate(${screen.x}px, ${screen.y}px) translate(-50%, -150%)`;
    }
  }

  update() {
    const { world, house, settings, selection, paused } = this.view;
    if (!settings.openingGuide || paused || world.outcome) {
      if (!this.bar.hidden) this.show(null);
      return;
    }
    // Only orders, selection changes and simulation ticks can change the hint. The marker follows the camera every frame.
    if (this.tick !== world.tick || this.version !== selection.version) {
      this.tick = world.tick;
      this.version = selection.version;
      this.step = openingStep(world, house, selection);
    }
    const step = this.step;
    if (step?.complete) this.finish();
    else this.show(step);
  }
}
