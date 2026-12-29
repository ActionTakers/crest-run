// sooner.mjs: makes ready what a level has not shown yet, before it comes into the picture.
// The graphics program, the pictures (textures) and the shape (geometry) of an object go to the graphics card when it is drawn for the
// first time. What is hidden while a level starts, or lies behind the player, was therefore made ready in the very frame in which it
// came into the picture, in the middle of the level, and that frame took 0.1 to 0.2 s (the megalodon of the Iron Hawk level, builds
// up to 0.19.6). Now it is done while the level starts, in this order and a little in each frame:
// 1. look: now and then, which objects of the scene are new here, hidden or not? As long as more of them arrive it waits.
// 2. ask: renderer.compile is given them one by one, until one has asked for a new program. The browser makes the programs beside the
//    game where it can (KHR_parallel_shader_compile).
// 3. pictures: those that are not on the card yet, one for each frame.
// 4. draw: when the programs are there, every new object once, a few for each frame, and one for which a program was made for itself,
//    because a driver finishes a program at its first draw. It goes into a small picture target that is never shown, or into a corner
//    of the screen (in the headset: of its own surface) that the real frame covers in the same turn.
// All of it for the way in which the picture is drawn now, and, while the governor may change the tier, for that other way too: there
// only what is hidden, because view/lighter.mjs does what is shown.
// Nothing of it is seen, and nothing in the scene is changed: not a place, and not a bounding sphere (three.js works that out at the
// first draw and keeps it, so that an object that gets its shape or its place later would be taken for out of view).
// It is off until the display's rate is known, and in film mode (main.mjs). An object that is made new in the middle of a level and
// shown at once is not seen ahead. Tests: tests/sooner.test.mjs, tools/smoke.mjs (part o). Written 2026-12-26 by the yacht project
// session.
import * as THREE from 'three';
import { CORNER, there, everywhere } from './lighter.mjs?v=714517e9';

const NONE = [];
function pictures(o, out = []) {
  for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
    if (!m) continue;
    for (const v of Object.values(m)) if (v && v.isTexture) out.push(v);
    if (m.uniforms) for (const u of Object.values(m.uniforms)) for (const v of Array.isArray(u && u.value) ? u.value : [u && u.value]) if (v && v.isTexture) out.push(v);
  }
  return out;
}
const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };

export class Sooner {
  // ways(): how the picture is drawn now, and after it the way that the governor may change to, if it may: each { key: its name, to: what
  // a hidden draw goes into: a target, or null for the screen }. every: frames between two looks; patience: frames to wait for programs
  // that never report that they are there; looks: how often the number of new objects may change before they are asked for all the same;
  // few: objects asked for, or drawn, in one frame
  constructor(renderer, scene, ways = () => [{ key: 'screen', to: null }], { every = 20, patience = 600, looks = 12, few = 12 } = {}) {
    Object.assign(this, { renderer, scene, ways, every, patience, looks, few });
    this.on = false; this.bag = new THREE.Group(); this.camera = everywhere();
    this.asked = 0; this.made = 0; this.put = 0; this.drawn = 0;     // objects asked for, programs made, pictures put on the card, frames with a hidden draw: told to the tests
    this._view = new THREE.Vector4(); this._cut = new THREE.Vector4();
    this.forget();
  }
  // everything is new again: at the start of every level (stage.setRace). What is on the card still costs a look and an empty turn, no more
  forget() {
    this.known = new Map();                                          // way -> object -> the materials that it was made ready with
    this.fresh = [];                                                 // what the last look found, as jobs: { o: object, m: its material, key: way, own: a program was made for it }
    this.todo = []; this.waiting = []; this.images = []; this.later = []; this.line = [];      // jobs to ask for; programs on their way; pictures, and those that are not loaded yet; jobs to draw
    this.tick = 0; this.count = 0; this.tries = 0; this.waited = 0;
  }
  has(key, o) { const k = this.known.get(key), s = k && k.get(o); return !!s && s.has(o.material); }
  done({ key, o, m }) { let k = this.known.get(key); if (!k) this.known.set(key, k = new WeakMap()); const s = k.get(o); if (s) s.add(m); else k.set(o, new WeakSet([m])); }
  look() {
    const W = this.ways(), F = this.fresh; F.length = 0;
    W.forEach(({ key }, i) => this.scene.traverse((o) => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && o.material && !this.has(key, o) && !(i && shown(o))) F.push({ o, m: o.material, key, own: false }); }));
    return F;
  }
  get busy() { return !!(this.todo.length || this.images.length || this.waiting.length || this.line.length); }
  // nothing new in the scene and nothing left to do: the tests wait for this
  get quiet() { return !this.busy && !this.look().length; }
  onCard(t) { if (t.isRenderTargetTexture) return true; const p = this.renderer.properties.get(t); return p.__webglTexture !== undefined && p.__version === t.version; }
  inScene(o) { for (let p = o; p; p = p.parent) if (p === this.scene) return true; return false; }     // not when its level has gone: then it must not go to the card again
  // the target of a job, or undefined when the picture is no longer drawn in that way, nor soon, or the object has gone or changed: then it is left out, and a later look finds it if it is there
  target(job, W) { const w = W.find((x) => x.key === job.key); return w && job.o.material === job.m && this.inScene(job.o) ? w.to : undefined; }
  // once for every drawn frame, before the frame itself. True when it did something: one thing for each frame
  frame() {
    if (!this.on) return false;
    if (this.todo.length) return this.ask();
    while (this.images.length) {
      const job = this.images.shift(), [o, t] = job; if (this.onCard(t) || !this.inScene(o)) continue;
      if (!t.version) { this.later.push(job); continue; }            // its file is still on its way
      this.renderer.initTexture(t); this.put++; return true;
    }
    if (this.waiting.length) {
      while (this.waiting.length && there(this.waiting[this.waiting.length - 1])) this.waiting.pop();
      if (this.waiting.length && ++this.waited < this.patience) return false;
      this.waiting.length = 0;
    }
    if (this.line.length) return this.draw();
    if (++this.tick < this.every) return false;
    this.tick = 0; if (this.later.length) this.later = this.later.filter((job) => !(job[1].version && this.images.push(job)));
    const n = this.look().length;
    if (!n) { this.count = 0; this.tries = 0; return false; }
    if (n !== this.count && ++this.tries < this.looks) { this.count = n; return false; }     // more of them arrive: look again later
    this.count = 0; this.tries = 0; this.waited = 0; this.asked += n;
    for (const job of this.fresh) { this.todo.push(job); for (const t of pictures(job.o)) if (!this.onCard(t)) this.images.push([job.o, t]); }
    this.fresh.length = 0; return this.ask();
  }
  ask() {
    const r = this.renderer, P = r.info.programs, was = r.getRenderTarget(), from = P.length, W = this.ways();
    try {
      for (let n = 0; n < this.few && this.todo.length && P.length === from; n++) {
        const job = this.todo.shift(), to = this.target(job, W), kids = job.o.children; if (to === undefined) continue;
        job.o.children = NONE; this.bag.children = [job.o]; r.setRenderTarget(to);
        try { r.compile(this.bag, this.camera, this.scene); } finally { job.o.children = kids; }
        job.own = P.length > from; this.line.push(job);
      }
    } finally { r.setRenderTarget(was); this.bag.children = NONE; }
    for (let i = from; i < P.length; i++) this.waiting.push(P[i]);
    this.made += P.length - from; return true;
  }
  draw() {
    const W = this.ways(), now = []; let to, key;
    while (this.line.length && now.length < this.few) {
      const job = this.line[0]; if (now.length && (job.own || job.key !== key)) break;
      this.line.shift(); const t = this.target(job, W); if (t === undefined) continue;
      now.push(job.o); this.done(job); to = t; key = job.key; if (job.own) break;
    }
    if (!now.length) return false;
    const r = this.renderer, S = this.scene, lights = []; S.traverseVisible((o) => { if (o.isLight) lights.push(o); });     // the lights that the real frame has: with others three.js would draw with other programs
    const target = r.getRenderTarget(), view = r.getViewport(this._view), cut = r.getScissor(this._cut), test = r.getScissorTest(), sort = r.sortObjects, eyes = r.xr.enabled, all = S.children, move = S.matrixWorldAutoUpdate;
    const was = now.map((o) => [o.visible, o.frustumCulled, o.children]), large = to && to.width > CORNER ? [to.viewport.clone(), to.scissor.clone(), to.scissorTest] : null;     // the headset's own surface: only a corner of it
    try {
      for (const o of now) { o.visible = true; o.frustumCulled = false; o.children = NONE; }
      this.bag.children = now; S.children = [...lights, this.bag]; S.matrixWorldAutoUpdate = false; r.sortObjects = false; r.xr.enabled = false;
      if (large) { to.viewport.set(0, 0, CORNER, CORNER); to.scissor.set(0, 0, CORNER, CORNER); to.scissorTest = true; }
      r.setRenderTarget(to); if (!to) { r.setViewport(0, 0, CORNER, CORNER); r.setScissor(0, 0, CORNER, CORNER); r.setScissorTest(true); }
      r.render(S, this.camera);
    } finally {
      now.forEach((o, i) => { [o.visible, o.frustumCulled, o.children] = was[i]; }); if (large) { to.viewport.copy(large[0]); to.scissor.copy(large[1]); to.scissorTest = large[2]; }
      this.bag.children = NONE; S.children = all; S.matrixWorldAutoUpdate = move; r.sortObjects = sort; r.xr.enabled = eyes;
      r.setViewport(view); r.setScissor(cut); r.setScissorTest(test); r.setRenderTarget(target);
    }
    this.drawn++; return true;
  }
}
