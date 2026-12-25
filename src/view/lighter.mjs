// lighter.mjs: makes the graphics programs of the lighter tier before the frame-rate governor (sim/governor.mjs) needs them.
// The lighter tier draws straight to the screen, with the renderer's own tone mapping; the other tiers draw into a picture target
// first (view/post.mjs). So a material needs a second graphics program there. Until build 0.19.5 those were made in the one frame
// in which the governor dropped the tier, in the middle of a level, and the picture stood still for it, the first time only.
// Now they are made while a level starts, in three steps:
// 1. look: now and then, which shown objects are new here? As long as more of them arrive (models still on their way) it waits.
// 2. ask: renderer.compile is given those objects, with the screen as the target. That only asks: where the browser can, it makes
//    the programs beside the game (KHR_parallel_shader_compile).
// 3. draw: when they are there, one frame of the scene goes into a corner of 16 x 16 points of the screen, because a graphics
//    driver finishes a program at its first draw. The real frame is drawn over it in the same turn: nobody sees it.
// What comes into the picture later in a level goes the same way. An object that needs no new program costs a look and no more.
// Off (main.mjs) when the tier cannot drop: with a fixed quality setting, on the lightest tier, in film mode and in the headset.
// Tests: tests/lighter.test.mjs, tools/smoke.mjs (part c). Written 2026-12-25 by the yacht project session.
import * as THREE from 'three';

export const CORNER = 16;     // the side of the hidden frame, points
const ALL = 1e5;              // metres: its camera has the whole scene in view, also what lies behind the player
const there = (p) => p.program === undefined || p.isReady();   // made, or gone again with the material that wanted it

export class Lighter {
  // form(on): puts the scene into the form in which the lighter tier draws it (true), and back (false). every: frames between two
  // looks; patience: frames to wait for programs that never report that they are there; looks: how often the number of new objects
  // may change before they are asked for all the same
  constructor(renderer, scene, form = () => {}, { every = 20, patience = 600, looks = 12 } = {}) {
    Object.assign(this, { renderer, scene, form, every, patience, looks });
    this.on = false;
    this.known = new WeakMap();                       // object -> the material it was asked for with
    this.fresh = []; this.bag = new THREE.Group();    // the new objects; compile() gets them as children of a group they do not hang in
    this.camera = new THREE.OrthographicCamera(-ALL, ALL, ALL, -ALL, -ALL, ALL);
    this.tick = 0; this.count = 0; this.tries = 0;    // the looks: frames since the last one, new objects seen then, looks in a row that saw another number
    this.waiting = []; this.waited = 0; this.due = false;   // programs on their way, frames waited for them, and whether a hidden frame is due
    this.asked = 0; this.made = 0; this.drawn = 0;    // objects asked for, programs made, hidden frames drawn: told to the tests
    this._view = new THREE.Vector4(); this._cut = new THREE.Vector4();
    this._see = (o) => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && o.material && this.known.get(o) !== o.material) this.fresh.push(o); };
  }
  // the shown objects that were not asked for yet (or have another material since)
  look() { this.fresh.length = 0; this.scene.traverseVisible(this._see); return this.fresh; }
  // nothing new in the picture and nothing on its way: the tests wait for this
  get quiet() { return !this.waiting.length && !this.due && !this.look().length; }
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
    const r = this.renderer, P = r.info.programs, had = new Set(P), target = r.getRenderTarget();
    this.bag.children = this.fresh; this.form(true); r.setRenderTarget(null);
    try { r.compile(this.bag, this.camera, this.scene); } finally { r.setRenderTarget(target); this.form(false); this.bag.children = []; }
    for (const o of this.fresh) this.known.set(o, o.material);
    this.asked += this.fresh.length; this.fresh.length = 0;
    for (const p of P) if (!had.has(p)) this.waiting.push(p);
    if (this.waiting.length) { this.made += this.waiting.length; this.waited = 0; this.due = true; }
  }
  draw() {
    const r = this.renderer, target = r.getRenderTarget(), view = r.getViewport(this._view), cut = r.getScissor(this._cut), test = r.getScissorTest();
    this.form(true); r.setRenderTarget(null); r.setViewport(0, 0, CORNER, CORNER); r.setScissor(0, 0, CORNER, CORNER); r.setScissorTest(true);
    try { r.render(this.scene, this.camera); } finally { r.setViewport(view); r.setScissor(cut); r.setScissorTest(test); r.setRenderTarget(target); this.form(false); }
    this.due = false; this.drawn++;
  }
}
