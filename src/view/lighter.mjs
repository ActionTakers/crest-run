// lighter.mjs: makes the graphics programs of another tier before the frame-rate governor (sim/governor.mjs) needs them.
// The lighter tier draws straight to the screen, with the renderer's own tone mapping; the other tiers draw into a picture target
// first (view/post.mjs). So a material needs a second graphics program there. Until build 0.19.5 those were made in the one frame
// in which the governor changed the tier, in the middle of a level, and the picture stood still for it, the first time only.
// Now they are made while a level starts, in three steps:
// 1. look: now and then, which shown objects are new here? As long as more of them arrive (models still on their way) it waits.
// 2. ask: renderer.compile is given those objects, with that tier's target (the screen for the lighter tier). That only asks:
//    where the browser can, it makes the programs beside the game (KHR_parallel_shader_compile).
// 3. draw: when they are there, one frame of the scene goes into a corner of 16 x 16 points of the screen, because a graphics
//    driver finishes a program at its first draw. The real frame is drawn over it in the same turn: nobody sees it.
// What comes into the picture later in a level goes the same way. An object that needs no new program costs a look and no more.
// There are two of them (view/stage.mjs). "lighter" works on the game's own tier, for a drop. "fuller" (since build 0.19.6) works on
// the lighter tier, for the way back up: a level that starts there has made none of the programs of the game's own tier yet, and a
// game that starts there has never drawn the passes of the picture pipeline (view/post.mjs) either. Its hidden frame of the scene
// goes into a small picture target that is never shown; the pipeline's last pass goes into the corner of the screen.
// Off (main.mjs) when the governor cannot change the tier: with a fixed quality setting, in film mode and in the headset.
// Both look at what is shown. What is hidden is made ready by view/sooner.mjs (since build 0.19.7), for the same two tiers.
// Tests: tests/lighter.test.mjs, tools/smoke.mjs (parts c and n). Written 2026-12-25 by the yacht project session.
import * as THREE from 'three';

export const CORNER = 16;     // the side of the hidden frame, points
const ALL = 1e5;              // metres: its camera has the whole scene in view, also what lies behind the player
export const there = (p) => p.program === undefined || p.isReady();   // made, or gone again with the material that wanted it
export const everywhere = () => new THREE.OrthographicCamera(-ALL, ALL, ALL, -ALL, -ALL, ALL);

export class Lighter {
  // form(on): puts the scene into the form in which the other tier draws it (true), and back (false). into(): the small target for
  // the hidden frame, of the kind that tier draws into, or null when it draws straight to the screen. passes: what that tier draws
  // besides the scene, each with a target of the same meaning. every: frames between two looks; patience: frames to wait for
  // programs that never report that they are there; looks: how often the number of new objects may change before they are asked for
  // all the same
  constructor(renderer, scene, form = () => {}, { into = () => null, passes = [], every = 20, patience = 600, looks = 12 } = {}) {
    Object.assign(this, { renderer, scene, form, into, passes, every, patience, looks });
    this.on = false;
    this.known = new WeakMap();                       // object -> the material it was asked for with
    this.fresh = []; this.bag = new THREE.Group();    // the new objects; compile() gets them as children of a group they do not hang in
    this.camera = everywhere();
    this.tick = 0; this.count = 0; this.tries = 0;    // the looks: frames since the last one, new objects seen then, looks in a row that saw another number
    this.waiting = []; this.waited = 0; this.due = false;   // programs on their way, frames waited for them, and whether a hidden frame is due
    this.asked = 0; this.made = 0; this.drawn = 0;    // objects asked for, programs made, hidden frames drawn: told to the tests
    this._view = new THREE.Vector4(); this._cut = new THREE.Vector4();
    this._see = (o) => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && o.material && this.known.get(o) !== o.material) this.fresh.push(o); };
  }
  // the shown objects that were not asked for yet (or have another material since)
  look() { this.fresh.length = 0; this.scene.traverseVisible(this._see); for (const [o] of this.passes) this._see(o); return this.fresh; }
  get busy() { return this.due || this.waiting.length > 0; }
  // nothing new in the picture and nothing on its way: the tests wait for this
  get quiet() { return !this.busy && !this.look().length; }
  // once for every drawn frame, before the frame itself
  frame() {
    if (!this.on) return;
    if (this.waiting.length) {
      while (this.waiting.length && there(this.waiting[this.waiting.length - 1])) this.waiting.pop();
      if (this.waiting.length && ++this.waited < this.patience) return;
      this.waiting.length = 0;
    } else if (++this.tick < this.every) return;
    this.tick = 0;
    const n = this.look().length;
    if (!n) { this.count = 0; this.tries = 0; if (this.due) this.draw(); return; }
    if (n !== this.count && ++this.tries < this.looks) { this.count = n; return; }     // more of them arrive: look again later
    this.count = 0; this.tries = 0; this.ask();
  }
  ask() {
    const r = this.renderer, P = r.info.programs, had = new Set(P), target = r.getRenderTarget(), passes = this.passes.filter(([o]) => this.fresh.includes(o));
    this.bag.children = passes.length ? this.fresh.filter((o) => !passes.some(([p]) => p === o)) : this.fresh; this.form(true); r.setRenderTarget(this.into());
    try {
      r.compile(this.bag, this.camera, this.scene);
      for (const [o, to] of passes) { r.setRenderTarget(to()); r.compile(o, this.camera); }      // by itself: a pass knows no light and no air
    } finally { r.setRenderTarget(target); this.form(false); this.bag.children = []; }
    for (const o of this.fresh) this.known.set(o, o.material);
    this.asked += this.fresh.length; this.fresh.length = 0;
    for (const p of P) if (!had.has(p)) this.waiting.push(p);
    if (this.waiting.length) { this.made += this.waiting.length; this.waited = 0; this.due = true; }
  }
  draw() {
    const r = this.renderer, target = r.getRenderTarget(), view = r.getViewport(this._view), cut = r.getScissor(this._cut), test = r.getScissorTest();
    const show = (what, to) => {
      r.setRenderTarget(to); if (!to) { r.setViewport(0, 0, CORNER, CORNER); r.setScissor(0, 0, CORNER, CORNER); r.setScissorTest(true); }   // a target of its own is no larger than that
      r.render(what, this.camera);
    };
    this.form(true);
    try { show(this.scene, this.into()); for (const [o, to] of this.passes) show(o, to()); } finally { r.setViewport(view); r.setScissor(cut); r.setScissorTest(test); r.setRenderTarget(target); this.form(false); }
    this.due = false; this.drawn++;
  }
}
