// Everything between the simulation and the screen (spec §3): renderer, the BattleStage (terrain, views,
// effects, event effects), RTS camera, input, overlay, HUD and the frame loop. Scenes build a World and hand it over.
// A campaign mission (world.mission, game/mission.js) adds its objective line to the HUD, says Restart mission and
// Quit mission in the game menu, and ends its own way (C2): a win brings seven Carryalls over the battlefield
// (render/flyover.js), then the result goes to the menu shell as 'missionEnd' — or, with no shell, to the end screen.
// Once a mission is over its result is never thrown away: Esc or the menu button skip to the hand-off, and Quit
// mission or Restart mission before it hand the result over instead.
import { Renderer3D } from '../render/renderer.js';
import { CameraRig } from '../render/camera-rig.js';
import { screenToGround, screenToPlane, worldToScreen, pixelsPerUnit } from '../render/picking.js';
import { PlacementGhost } from '../render/placement-ghost.js';
import { SoundEngine } from '../audio/engine.js';
import { VoicePlayer, WebVoiceOutput } from '../audio/voice.js';
import { EndScreen } from '../ui/end-screen.js';
import { endStats } from '../sim/victory.js';
import { Overlay } from '../render/overlay.js';
import { CameraControl } from '../input/camera-control.js';
import { Pointer } from '../input/pointer.js';
import { Keyboard } from '../input/keyboard.js';
import { Selection } from '../input/selection.js';
import { Groups } from '../input/groups.js';
import { Controller } from '../input/controller.js';
import { makeCursorSetter, makeScrollCursor } from '../ui/cursors.js';
import { GameMenu, menuWords } from '../ui/game-menu.js';
import { toggleFullscreen, isFullscreen } from '../ui/fullscreen.js';
import { quitToMenu, postToShell, inShell } from '../core/shell.js';
import { wakeCheck } from '../render/wake.js';
import { Hud } from '../ui/hud.js';
import { Sidebar } from '../ui/sidebar.js';
import { Radar } from '../ui/radar.js';
import { SelectionPanel, selectionPanelModel } from '../ui/selection-panel.js';
import { unitVisibleTo, structureVisibleTo } from '../sim/fog.js';
import { sidebarModel } from '../ui/sidebar-model.js';
import { IconFactory } from '../render/icons.js';
import { HOUSES } from '../data/houses.js';
import { FpsMeter } from '../ui/fps.js';
import { showCrash } from '../ui/crash.js';
import { FixedLoop } from '../core/loop.js';
import { guardFrame } from '../core/guard.js';
import { DT, GAME_SPEED } from '../data/tuning.js';
import { checkInvariants } from '../sim/invariants.js';
import { createDebugApi } from './debug.js';
import { BattleStage } from './battle-stage.js';
import { Announcer } from './announcer.js';
import { BattleMusic } from '../audio/music/music.js';
import { Flyover } from '../render/flyover.js';

const HANDOFF_WAIT = 5000;   // ms for the menu shell to take a mission's result before the end screen shows instead

export class GameView {
  constructor({ world, house, settings, params, focus, scene = 'skirmish' }) {
    this.world = world;
    this.house = house;
    this.sceneName = scene;
    this.handoff = null;   // a mission's end: 'flyover', 'posted' (to the menu shell) or 'screen'
    this.settings = settings;
    this.params = params;
    this.debug = params.bool('debug');
    document.getElementById('app').classList.add('has-sidebar');   // before the renderer measures the canvas
    const canvas = (this.canvas = document.getElementById('gl'));
    const r3d = (this.r3d = new Renderer3D(canvas, settings.quality));
    r3d.renderer.info.autoReset = false;
    this.rig = new CameraRig(r3d.camera, world.map.w, world.map.h);
    const dist = params.num('dist');
    if (dist) this.rig.goalDistance = this.rig.distance = dist;
    this.rig.lookAt(focus.x, focus.z, true);
    this.sound = new SoundEngine({ enabled: settings.sound, volume: settings.volume, early: inShell() });   // the shell's frame may play at once
    this.stage = new BattleStage({
      world, scene: r3d.scene, quality: r3d.quality, viewer: house, sound: this.sound, rig: this.rig,
      onShake: (amount) => { this.rig.shake = Math.max(this.rig.shake, amount); },
    });
    const hf = (this.hf = this.stage.hf);
    this.heightAt = this.stage.heightAt;
    this.ghost = new PlacementGhost(r3d.scene, hf);
    const anchor = document.createElement('div');
    anchor.className = 'pull-anchor';
    document.getElementById('ui').appendChild(anchor);
    this.cameraControl = new CameraControl(this.rig, canvas, settings, { onScroll: makeScrollCursor(document.getElementById('app'), anchor) });
    this.overlay = new Overlay(document.getElementById('overlay'));
    this.hud = new Hud(document.getElementById('ui'));
    this.announcer = new Announcer({   // voiced lines for the player's house; the message bar keeps the text
      world, house, player: new VoicePlayer({ output: new WebVoiceOutput(this.sound, house), volume: settings.voiceVolume }),
      onMessage: (text) => this.hud.message(text),
    });
    // the soundtrack (spec §6 Music): peace and battle tracks as the fighting comes and goes, through the master
    this.music = new BattleMusic({ world, house, engine: this.sound, settings });
    const click = (fn) => (...args) => { this.sound.play('click'); return fn(...args); };
    this.icons = new IconFactory(r3d.renderer, { environment: r3d.scene.environment });
    this.sidebar = new Sidebar(document.getElementById('ui'), {
      iconFor: (typeId) => this.icons.forItem(typeId, house),
      onCommand: click((cmd) => world.issue(house, cmd)),
      onPlace: click((typeId) => this.controller.startPlacement(typeId)),
      onTool: click((tool) => this.controller.setMode(this.controller.mode?.kind === tool ? null : { kind: tool })),
      onSpecial: click((special) => {
        if (!special.aim) return world.issue(house, { type: 'palace' });
        this.announcer.say('selectTarget', performance.now() / 1000);
        return this.controller.setMode({ kind: 'palace' });
      }),
      onMenu: click(() => this.openMenu()),
      onFullscreen: click(() => toggleFullscreen()),
    });
    this.sidebar.el.style.setProperty('--house', `#${(HOUSES[house]?.color ?? 0xd9a52e).toString(16).padStart(6, '0')}`);
    this.radar = new Radar(this.sidebar.radarEl, {
      world, house,
      onJump: (x, z) => this.rig.lookAt(x, z, true),
      onOrder: (tx, ty) => this.controller.orderTile(tx, ty),
      ordersOnLeft: () => settings.scheme !== 'modern' && this.controller.ownSelected().length > 0,
      ordersOnRight: () => settings.scheme === 'modern',
    });
    this.panel = new SelectionPanel(document.getElementById('ui'), {
      iconFor: (typeId, houseId) => this.icons.forItem(typeId, houseId),
      onButton: click((id) => this.panelAction(id)),
    });
    this.endScreen = new EndScreen(document.getElementById('ui'), {
      onReplay: () => {
        if (world.mission) { location.reload(); return; }   // the same mission, the same map
        const q = new URLSearchParams(location.search);
        q.set('seed', String((Number(q.get('seed')) || 1) + 1));
        location.search = q.toString();
      },
      onMenu: () => quitToMenu(),
    });
    this.endAt = 0;
    this.userPaused = false;
    this.menu = new GameMenu(document.getElementById('ui'), {
      settings,
      onClose: () => this.setMenuOpen(false),
      onRestart: () => this.restart(),
      onQuit: () => this.quit(),
      onFullscreen: () => toggleFullscreen(),
      isFullscreen: () => isFullscreen(),
      onSettings: (key, value) => this.applySetting(key, value),
      words: menuWords({ mission: !!world.mission, inShell: inShell() }),
    });


    this.fps = params.bool('fps') ? new FpsMeter(document.getElementById('ui'), r3d.renderer) : null;
    this.selection = new Selection();
    this.groups = new Groups();
    this.project = (x, z, lift = 0) => {
      const y = this.heightAt(x, z) + lift;
      const s = worldToScreen(r3d.camera, x, y, z, r3d.width, r3d.height);
      s.pxPerUnit = pixelsPerUnit(r3d.camera, x, y, z, r3d.height);
      s.visible = s.visible && s.x > -60 && s.x < r3d.width + 60 && s.y > -60 && s.y < r3d.height + 60;
      return s;
    };
    this.ground = (sx, sy) => screenToGround(r3d.camera, (sx / r3d.width) * 2 - 1, 1 - (sy / r3d.height) * 2, this.heightAt, hf.maxHeight + 0.5);
    this.positionOf = (u) => this.stage.unitViews.renderPos(u);
    this.controller = new Controller({
      world, house, selection: this.selection, groups: this.groups, settings, project: this.project, ground: this.ground,
      rig: this.rig, positionOf: this.positionOf,
      structureAt: (sx, sy, g) => this.stage.structureViews.under(r3d.camera, (sx / r3d.width) * 2 - 1, 1 - (sy / r3d.height) * 2, g),
      viewport: () => ({ left: 0, top: 0, right: r3d.width, bottom: r3d.height }),
      onCursor: makeCursorSetter(canvas),
      onMarker: (x, z) => this.overlay.marker(x, z),
      onDragBox: (box) => this.overlay.setDragBox(box),
      onGhost: (p) => this.ghost.show(p),
      onNotice: (text) => this.hud.message(text),
      onMode: (mode) => this.sidebar.setTool(mode?.kind ?? null),
      canSee: (u) => unitVisibleTo(world, house, u),
      canSeeStructure: (s) => structureVisibleTo(world, house, s),
    });
    new Pointer(canvas, this.controller, { rightDrag: () => settings.rightDragScroll });
    new Keyboard((key, code, mods) => this.onKey(key, code, mods));
    this.loop = new FixedLoop(DT);
    this.speed = GAME_SPEED[settings.gameSpeed] ?? 1;
    this.paused = false;
    this.pausedAt = 0;
    this.lost = false;
    this.last = performance.now();
    this.stageNow = this.last;   // the battle's own clock for its animations and effects: it stands still while paused
    this.updatePaused();   // a battle opened in a hidden tab starts paused
    document.addEventListener('visibilitychange', () => { this.updatePaused(); this.last = performance.now(); this.hush(document.hidden); });
    this.hush(document.hidden);
    r3d.onContextLost = () => {
      this.lost = true;
      this.updatePaused();
      this.hud.message('The graphics device was reset — restoring…', 3600);
      setTimeout(() => { if (this.lost) showCrash(new Error('The graphics device was lost and did not come back.')); }, 5000);
    };
    // three.js rebuilds every GPU resource from the CPU side, so the battle simply carries on
    r3d.onContextRestored = () => {
      const real = this.lost;
      this.lost = false;
      this.updatePaused();
      this.last = performance.now();
      if (real) this.hud.message('Graphics restored', 2);
    };
    this.wake = wakeCheck(() => r3d.refresh());
    this.onFrame = null;
    this.nextInvariantCheck = 0;
  }

  handleEvents() {
    for (const e of this.world.events.drain()) this.onEvent(e);
    this.stage.catchingUp = false;
  }

  onEvent(e, spot) {
    this.stage.onEvent(e, this.stageNow);
    this.announcer.onEvent(e, performance.now() / 1000);
    this.music.onEvent(e);
    if (spot) this.hud.alert(e.text, spot);
    else if (e.type === 'eva' && e.house === this.house) this.hud.message(e.text);
    else if (e.type === 'deployed' && e.house === this.house) this.hud.message('Construction Yard deployed.');
    else if (e.type === 'sold' && e.house === this.house) this.hud.message('Structure sold.');
    else if (e.type === 'houseDefeated' && e.house !== this.house && e.text) this.hud.message(e.text);   // 'House Ordos has been defeated.' (sim/victory.js)
    if (e.type === 'gameOver') {
      if (this.world.mission) { if (!this.handoff) this.missionEndAt = performance.now() + (e.winner === this.house ? 1500 : 2500); }   // "Mission accomplished" first
      else this.endAt = performance.now() + 2500;
    }
  }

  /** Quit mission goes back to the campaign in the menu shell (C2) — with the result, once the mission is over;
   *  anything else, or a battle on its own, to the main menu. */
  quit() {
    if (this.world.mission && inShell()) {
      if (this.resultPending) { this.menu.close(); this.finishNow(); return; }
      if (postToShell({ dune: 'quit', screen: 'campaign' })) return;
    }
    quitToMenu();
  }

  /** Restart mission plays it again (the same seed) — but a mission that is over hands its result to the campaign first. */
  restart() {
    if (this.resultPending && inShell()) { this.menu.close(); this.finishNow(); return; }
    location.reload();
  }

  /** A mission that is over and whose result has gone nowhere yet: the wait after the outcome, or the fly-over. */
  get resultPending() {
    return !!this.world.mission && !!this.world.outcome && (!this.handoff || this.handoff === 'flyover');
  }

  /** Skips what is left of a mission's end and hands the result over now; false when there is nothing to skip. */
  finishNow() {
    if (!this.resultPending) return false;
    this.missionEndAt = 0;
    this.flyover?.dispose();
    this.flyover = null;
    this.handOff(performance.now());
    return true;
  }

  /** A mission's objective line, and its end: the fly-over after a win, then the hand-off. */
  missionFrame(now, live) {
    const m = this.world.mission;
    if (this.world.tick >= (this.objectiveTick ?? 0)) { this.objectiveTick = this.world.tick + 5; this.hud.objective(m.hudLine()); }
    if (this.missionEndAt && now >= this.missionEndAt) {
      this.missionEndAt = 0;
      if (this.world.outcome?.winner === this.house) {
        this.flyover = new Flyover(this.r3d.scene, { house: this.house, heightAt: this.heightAt });
        this.flyover.start(this.rig);
        this.handoff = 'flyover';
        this.fanfare();
      } else this.handOff(now);
    }
    this.holdFanfare();
    if (this.flyover?.update(live)) { this.flyover.dispose(); this.flyover = null; this.handOff(now); }
    if (this.handoff === 'posted' && now >= this.handoffAt) this.showMissionEnd();   // nobody in the shell took it
  }

  /**
   * The house's victory theme over the Carryalls, as the Sega game plays it from the fly-over through the win
   * picture and the score: in the menu shell on the menu's music (C2 'fanfare'), so that it plays on into the
   * results once this frame closes instead of starting again there; alone, on the battle's own, which plays on under
   * the end screen.
   */
  fanfare() {
    this.fanfareHeld = this.fanfareRests();
    this.fanfareInShell = postToShell({ dune: 'fanfare', house: this.house, held: this.fanfareHeld });
    if (!this.fanfareInShell) this.music.end(true);
  }

  /** Paused (P) or muted (M): the battle's own music would rest, and so does the shell's fanfare. */
  fanfareRests() { return !!this.paused || !!this.sound?.muted; }

  /** Tells the shell when its fanfare is to rest or play on again (once a change). */
  holdFanfare() {
    if (!this.fanfareInShell || this.fanfareRests() === this.fanfareHeld) return;
    this.fanfareHeld = !this.fanfareHeld;
    postToShell({ dune: 'fanfare', house: this.house, held: this.fanfareHeld });
  }

  /** The result (C2 'missionEnd') to the menu shell, whose campaign saves it and moves on; alone, the end screen. */
  handOff(now) {
    if (postToShell(this.world.mission.result())) { this.handoff = 'posted'; this.handoffAt = now + HANDOFF_WAIT; }
    else this.showMissionEnd();
  }

  showMissionEnd() {
    this.handoff = 'screen';
    const stats = endStats(this.world, this.house);
    this.endScreen.show(stats, { mission: { title: this.world.mission.title } });
    if (!this.fanfareInShell) this.music.end(stats.won, stats.draw);   // the shell's fanfare plays on: not a second one
  }

  /** The camera's view on the ground (tile coordinates), for the radar outline. */
  viewQuad() {
    const out = [];
    for (const [x, y] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
      const p = screenToPlane(this.r3d.camera, x, y, 0.2);
      if (!p) return null;
      out.push(p);
    }
    return out;
  }

  panelAction(id) {
    const units = this.controller.ownSelected();
    const s = this.world.structures.get(this.selection.structureId);
    const issue = (cmd) => this.world.issue(this.house, cmd);
    if (['stop', 'guard', 'scatter', 'deploy', 'destruct'].includes(id) && units.length) issue({ type: id, ids: units.map((u) => u.id) });
    else if (id === 'return') issue({ type: 'returnToBase', ids: units.filter((u) => u.harvest).map((u) => u.id) });
    else if (s && id === 'repair') issue({ type: 'repair', structureId: s.id });
    else if (s && id === 'sell') issue({ type: 'sell', structureId: s.id });
    else if (s && id === 'primary') issue({ type: 'setPrimary', structureId: s.id });
  }

  onKey(key, code, mods) {
    if (this.menu.isOpen) return this.menu.onKey(key);
    if (key === 'F10' || (key === 'Escape' && !this.controller.mode)) { this.openMenu(); return true; }   // spec §5.7: Esc is the menu once no mode is left to cancel
    if (key === 'Enter' && mods.alt) { if (!mods.repeat) toggleFullscreen(); return true; }
    if (key === 'p' && !mods.ctrl) {
      if (!mods.repeat) this.togglePause();
      return true;
    }
    if (key === 'm' && !mods.ctrl) {
      if (!mods.repeat) this.hud.message(!this.sound.available ? 'Sound is not available in this browser' : this.sound.toggleMute() ? 'Sound off' : 'Sound on', 1.5);
      return true;
    }
    return this.controller.onKey(key, code, mods);
  }

  togglePause() {
    this.userPaused = !this.userPaused;
    this.updatePaused();
    if (this.userPaused) this.hud.hold('Paused — press P to continue');
    else { this.hud.release(); this.hud.message('Resumed', 1.5); }
  }

  /**
   * The battle stops for the game menu, P, a hidden tab or a lost graphics device — and with it what it shows and
   * says: the sounds hold where they are (the wind, echoes, an announcer line half said) and the effects freeze.
   */
  updatePaused() {
    const paused = document.hidden || this.lost || this.userPaused || this.menu.isOpen;
    if (paused === this.paused) return;
    this.paused = paused;
    const now = performance.now() / 1000;
    if (paused) this.pausedAt = now;
    else this.announcer.player.held(now - this.pausedAt);
    this.sound.setPaused(paused);
    this.music.setPaused(paused);   // the FM music holds with the context; a player's file has to be paused itself
  }

  /** A hidden page is a stopped game: it falls silent (the wind would blow on in a background tab) and has nothing stale to say on return. */
  hush(hidden) {
    this.sound.sleep(hidden);
    if (hidden) this.announcer.player.silence();
  }

  openMenu() {
    if (this.menu.isOpen || this.finishNow()) return;   // at a mission's end Esc skips the fly-over: the result goes on
    this.menu.open();
    this.setMenuOpen(true);
  }

  /** The menu stops the battle, the scrolling and any half-drawn selection box. */
  setMenuOpen(open) {
    this.cameraControl.suspended = open;
    if (!open) this.music.reroll?.();   // Sega mode: a new tune when the game menu closes, as on the Mega Drive
    if (open) { this.controller.setMode(null); this.overlay.setDragBox(null); }
    this.updatePaused();
    this.last = performance.now();
  }

  /** Options changed in the in-game menu: most are read live from `settings`; these need a nudge. */
  applySetting(key, value) {
    if (key === 'gameSpeed') this.speed = GAME_SPEED[value] ?? 1;
    else if (key === 'volume') { this.sound.volume = value; this.sound.setMuted(this.sound.muted); }
    else if (key === 'sound') this.sound.setMuted(!value);
    else if (key === 'voiceVolume') this.announcer.player.setVolume(value);
    else if (key === 'announcer') this.announcer.player.output?.setAnnouncer?.(value);   // the next line comes in that voice
  }

  frame(now) {
    const { world, r3d } = this;
    this.wake();
    const raw = Math.max(0, (now - this.last) / 1000);
    const dt = Math.min(0.1, raw);   // camera, HUD and animation step
    this.last = now;
    // the loop gets the real interval: it caps a stall at 0.25 s itself, so slow devices do not play in slow motion
    const { steps, alpha } = this.paused ? { steps: 0, alpha: 1 } : this.loop.advance(raw, this.speed);
    const live = this.paused ? 0 : dt;   // particles, debris, collapses, rotors: the battle's own motion holds while it is paused
    this.stageNow += live * 1000;
    if (!this.paused) this.announcer.frame(now / 1000, this.selection, this.radarWas);   // before the step takes the new orders; paused, it waits too (no sighting warnings under the menu)
    for (let i = 0; i < steps; i++) world.step();
    if (this.debug && world.time >= this.nextInvariantCheck) {
      this.nextInvariantCheck = world.time + 1;
      const problems = checkInvariants(world);
      if (problems.length) console.error('invariants:', problems.slice(0, 5).join('; '));
    }
    this.handleEvents();
    this.music.frame();   // the mood (paused, the battle's clock stands still), the music volume read live
    this.selection.prune((id) => { const u = world.units.get(id); return !!u && (!u.inside || !!u.docked) && unitVisibleTo(world, this.house, u); }, (id) => { const s = world.structures.get(id); return !!s && structureVisibleTo(world, this.house, s); });
    this.onFrame?.(dt);
    this.cameraControl.update(dt);
    this.rig.update(dt, this.heightAt);
    r3d.follow(this.rig.target.x, this.rig.target.z, this.rig.distance * 1.1);
    const e = r3d.camera.matrixWorld.elements;
    this.sound.setListener(this.rig.target.x, this.rig.target.z, e[0], e[2], this.rig.distance);
    this.stage.sync(alpha, live, this.stageNow);   // paused, the fires, wrecks and smoke hold still with the battle
    r3d.adaptResolution(raw, !this.paused && !world.outcome, this.settings.perfCheck);
    r3d.renderer.info.reset();
    r3d.render();
    this.controller.frame();
    this.overlay.draw({
      world, selection: this.selection, hoverId: this.controller.hoverId, hoverStructureId: this.controller.hoverStructureId,
      project: this.project, positionOf: this.positionOf, groups: this.groups, dt, healthBars: this.settings.healthBars, house: this.house,
      canSee: (u) => unitVisibleTo(world, this.house, u),
      canSeeStructure: (s) => structureVisibleTo(world, this.house, s),
    });
    this.panel.update(selectionPanelModel(world, this.selection, this.house));
    this.hud.update(dt, live);
    this.guide?.update();
    if (world.mission) this.missionFrame(now, live);
    const sidebar = sidebarModel(world, this.house);
    this.sidebar.update(sidebar, dt);
    this.radar.update(dt, { online: sidebar.radar, hint: sidebar.radarHint, ping: this.hud.ping, view: this.viewQuad() });
    if (this.radarWas !== undefined && sidebar.radar !== this.radarWas) this.sound.play('static');
    this.radarWas = sidebar.radar;
    if (this.endAt && now >= this.endAt) {
      this.endAt = 0;
      const stats = endStats(world, this.house);
      this.endScreen.show(stats);
      this.music.end(stats.won, stats.draw);   // victory or defeat once through; a draw stays silent
    }
    this.fps?.frame();
    this.wake.idle();
  }

  start() {
    const tick = guardFrame((now) => this.frame(now), showCrash);
    const loop = (now) => { if (tick(now)) requestAnimationFrame(loop); };
    requestAnimationFrame((now) => {
      this.last = now;
      this.rig.update(1, this.heightAt);
      if (!tick(now)) return;
      window.__dune = createDebugApi({ world: this.world, house: this.house, selection: this.selection, project: this.project, positionOf: this.positionOf, rig: this.rig, controller: this.controller, view: this, scene: this.sceneName });
      window.__dune.music = this.music.debug();
      window.__dune.ready = true;
      requestAnimationFrame(loop);
    });
  }
}
