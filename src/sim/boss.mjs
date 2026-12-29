// boss.mjs: the boss level "The Worldbearer". A dragon the size of an island swims in the sea; one of the crew stands on its back
// as the boss and throws fire at the yacht; six crystals glow along the dragon's flanks at the waterline. The yacht roams freely
// around the dragon (a Race in free mode on a ring course, as in sim/rescue.mjs); its bow cannon fires by itself at a crystal
// inside its cone; a fireball that lands near the yacht costs a part of its hull. Six crystals broken: the boss is beaten. Hull
// gone: the mission is lost. Pure (no DOM, no three.js), fixed step, seeded. Written 2026-11-15 by the yacht project session on
// the owner's words of that day ("think about fighting bosses while racing and create amazing boss levels"; of the crew: "weer
// anderen magen we bosslevels"; <local>). A first playable: every number is tuned on this PC with the
// stand-in driver below, never by a person on a phone. Tests: tests/boss.test.mjs.
// World and headings as in race-sim.mjs.
// Lab (on 0.18.0): swim, swell and SIZE=5 were ported from an uncommitted 0.13.0-era boss.mjs
// (sha256 f5f57bdb...d5fd). 0.18.0 import query strings and caller interfaces are kept.
import { DT, BOOST, Race } from './race-sim.mjs?v=714517e9';
import { buildCourse, wrapA } from './courses.mjs?v=714517e9';

const DEG = Math.PI / 180;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
function mulberry(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// The model is 7.81 units long. One world metre is shared by steering, contact, water and rendering.
export const SIZE = 5;
export const DRAGON = { key: 'dragon', name: 'The Worldbearer', world: 'dusk', R: 480, halfWidth: 475, sea: { count: 5, seed: 47, amp: 0.3 }, scale: 30 * SIZE,
  body: [-87, -58, -29, 0, 29, 58, 87].map((x) => ({ x: x * SIZE, z: 0, r: (Math.abs(x) > 80 ? 23 : 39) * SIZE })),
  boss: { x: -3.39 * 150, y: (0.82374 + 0.88) * 150, z: 0 }, startA: 250 * DEG };
export const CRYSTALS = [[-78, -1], [-78, 1], [0, -1], [0, 1], [74, -1], [74, 1]].map(([x, side], i) => ({ i, x: x * SIZE, z: side * 55 * SIZE }));
// pose of the dragon's middle at simulation time t: an oval path, a yaw that follows it, and a heave. Numbers from the
// uncommitted swim source; not a claim about real hydrodynamics.
export function swimPose(t) {
  const angle = t * 0.014;
  return {
    x: -310 * Math.sin(angle),
    z: 195 * (Math.cos(angle) - 1),
    yaw: -Math.atan2(195 * Math.sin(angle), 310 * Math.cos(angle)),
    heave: 6 * Math.sin(t * 0.48) + 3 * Math.sin(t * 0.19),
  };
}
function fromBody(point, pose, out) {
  const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  out.x = pose.x + point.x * c + point.z * s; out.z = pose.z - point.x * s + point.z * c;
}
// Radial swell used by the sim (impulse on the yacht) and by the sea/boss views. Shader constants in view/sea.mjs must match.
export const SWELL = { length: 220, speed: 29, height: 7, reach: 1250 };
export function crestAt(x, z, pose, t) {
  const r = Math.hypot(x - pose.x, z - pose.z);
  const phase = (r - t * SWELL.speed) * 2 * Math.PI / SWELL.length;
  return SWELL.height * Math.max(0, 1 - r / SWELL.reach) * ((1 + Math.cos(phase)) * 0.5) ** 5;
}
// Comfort and the XR camera (lab, Vera 30-11-2026). Named limits, not a medical claim.
// Raw swell is about 7.6 s (~0.13 Hz), in the 0.1-0.3 Hz nausea band. In VR, boat pitch and
// roll must not reach the camera; only a low-passed, capped heave may. Comfort on (the default)
// also reduces swell amplitude in VR; the period is unchanged. Non-VR chase keeps full swell.
export const PLAYER_CLEARANCE = 1.3;     // metres; nothing of the boss closer than this to the player
export const VR_SWELL_SCALE = 0.25;      // comfort-on amplitude scale in VR
export const VR_SWELL_HEAVE_MAX = 0.12;  // metres of swell heave allowed to reach the XR camera
export const VR_SWELL_HEAVE_TAU = 2;     // seconds; first-order low-pass, fc about 0.08 Hz

export function swellComfortScale({ xr = false, comfort = 'on' } = {}) {
  if (xr && comfort !== 'off') return VR_SWELL_SCALE;
  return 1;
}
// URL / in-XR toggle helpers. Default remains Comfort ('on'). 'full' is an alias for 'off'.
export function parseSwellQuery(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (v === 'off' || v === 'full') return 'off';
  if (v === 'on' || v === 'comfort') return 'on';
  return null;
}
export function toggleSwell(current) {
  return current === 'off' ? 'on' : 'off';
}
export function swellLabel(swell) {
  return swell === 'off' ? 'VR swell: Full' : 'VR swell: Comfort';
}
// Quest Touch xr-standard: buttons[5] is B (right) or Y (left).
export function xrSwellButtonDown(sources) {
  for (const src of sources || []) {
    const b = src && src.gamepad && src.gamepad.buttons && src.gamepad.buttons[5];
    if (b && (b.pressed || b.value > 0.5)) return true;
  }
  return false;
}
export function dampVrHeave(prev, target, dt, { max = VR_SWELL_HEAVE_MAX, tau = VR_SWELL_HEAVE_TAU } = {}) {
  const x = Number.isFinite(prev) ? prev : 0, y = Number.isFinite(target) ? target : 0, h = Math.max(0, Number(dt) || 0);
  const k = tau <= 0 ? 1 : 1 - Math.exp(-h / tau), next = x + (y - x) * k;
  return next < -max ? -max : next > max ? max : next;
}
export function vrCameraFromSwell(dampedHeave, { max = VR_SWELL_HEAVE_MAX } = {}) {
  const h = Number.isFinite(dampedHeave) ? dampedHeave : 0;
  return { pitch: 0, roll: 0, heave: h < -max ? -max : h > max ? max : h };
}
// The way the headset's floor looks in the Worldbearer fight: along the bow, but it turns no faster than XR_TURN times the fastest
// turn that the helm can give the yacht, which is the one with the brake on (rate, in radians a second: P.turnRate * P.brakeTurn).
// Where the yacht is held off the dragon's flank (keepOut, below) the bow swings at up to 126 degrees a second on top of the helm's
// own turn, and in a headset that is the whole world that turns, with nobody steering. The floor comes after the bow then; wherever
// else the yacht sails it is the bow. prev: the way it looked in the last frame, or null when a fight begins and when a player comes
// in: along the bow at once. dt: seconds of the game, so that it stands still in a pause.
export const XR_TURN = 1;
export function calmXrHeading(prev, h, rate, dt) {
  if (!Number.isFinite(prev)) return h;
  const left = wrapA(h - prev), most = XR_TURN * Math.max(0, rate) * Math.max(0, dt);
  return Math.abs(left) <= most ? h : wrapA(prev + Math.sign(left) * most);
}
// Where the headset's feet stand on the yacht in the Worldbearer fight: a short way toward the bow, on the
// centreline, on a low deck. Pitch and roll stay 0. The unsweelled boat Y (rideY) still carries the
// base sea (measured ~0.47 m half-amplitude, dominant ~0.66 Hz over 60 s); the Iron Hawk deck damps
// that with 0.35 * rideY, and the Worldbearer rig uses the same helper so the head only gets the
// damped base plus the already capped camHeave.
export const XR_RIDE_Y_SCALE = 0.35;     // same factor as the Iron Hawk deck rig
export const XR_HEAD_Y_AMP_MAX = 0.25;   // metres; Comfort half of (max-min) rig Y over 60 s (measured 0.183 m)
export const DRAGON_XR = Object.freeze({ ahead: 0.4, side: 0, floor: 0.55 });
export function dampedRideY(rideY, scale = XR_RIDE_Y_SCALE) {
  return (Number.isFinite(rideY) ? rideY : 0) * scale;
}
export function dragonXrRigPose(B, stand = DRAGON_XR) {
  const h = B.h || 0, fx = -Math.sin(h), fz = Math.cos(h);
  const rideY = B.rideY !== undefined ? B.rideY : (B.y || 0);
  const camHeave = B.camHeave || 0;
  const ahead = stand.ahead || 0, side = stand.side || 0, floor = stand.floor || 0;
  return {
    x: B.x + fx * ahead + Math.cos(h) * side,
    y: dampedRideY(rideY) + floor + camHeave,
    z: B.z + fz * ahead + Math.sin(h) * side,
    pitch: 0,
    roll: 0,
    yaw: Math.PI - (Number.isFinite(B.xrH) ? B.xrH : h),                 // xrH: where the floor looks while it comes after the bow
  };
}
// Shortest gap from the player to a body cylinder, a crystal, or the head. Body uses the same
// horizontal circles as keepOut; crystals and the head are points.
export function minBossGap(body, crystals, head, px, py, pz) {
  let gap = Infinity;
  for (const c of body || []) {
    const d = Math.hypot(c.x - px, c.z - pz) - (c.r || 0);
    if (d < gap) gap = d;
  }
  for (const c of crystals || []) {
    const d = Math.hypot(c.x - px, (c.y || 0) - py, c.z - pz);
    if (d < gap) gap = d;
  }
  if (head) {
    const d = Math.hypot(head.x - px, (head.y || 0) - py, head.z - pz);
    if (d < gap) gap = d;
  }
  return gap;
}
// A single rigid translation that puts every boss part at least `min` metres from the player.
export function bossClearanceShift(body, crystals, head, px, py, pz, min = PLAYER_CLEARANCE) {
  let need = 0, nx = 1, ny = 0, nz = 0;
  const consider = (dx, dy, dz, r, horiz) => {
    const d = horiz ? Math.hypot(dx, dz) : Math.hypot(dx, dy, dz);
    const gap = d - r;
    if (gap >= min) return;
    const push = min - gap;
    if (push <= need) return;
    need = push;
    if (d > 1e-9) {
      if (horiz) { nx = dx / d; ny = 0; nz = dz / d; }
      else { nx = dx / d; ny = dy / d; nz = dz / d; }
    } else { nx = 1; ny = 0; nz = 0; }
  };
  for (const c of body || []) consider(c.x - px, 0, c.z - pz, c.r || 0, true);
  for (const c of crystals || []) consider(c.x - px, (c.y || 0) - py, c.z - pz, 0, false);
  if (head) consider(head.x - px, (head.y || 0) - py, head.z - pz, 0, false);
  if (need <= 0) return { x: 0, y: 0, z: 0, pushed: false };
  return { x: nx * need, y: ny * need, z: nz * need, pushed: true };
}
// one crystal glows at a time and only that one can be hit; each next one is on the other flank, so the yacht has to go round
// the dragon's head or tail between them (with all six open at once the stand-in driver broke them in 27 s from one spot)
export const ORDER = [0, 3, 4, 1, 2, 5];
export const BOSS = {
  range: 330, cone: 32 * DEG, rate: 4.5, shellV: 310, hitR: 9, spread: 0.012, crystalHp: 10,
  hull: 5, fireS: 2.7, fireR: 8, hitKeep: 0.55, boost0: 40, boostCrystal: 20, boostRegen: 2.5, capS: 680,
  // per level: seconds between throws; from how many crystals broken on he throws two at once; how far his aim can be off (m;
  // fire inside fireR costs hull, so a yacht that sails straight on is hit by every throw on Normal and Hard, by about six in ten on Easy)
  levels: { easy: { every: 4.6, two: 99, aim: 13 }, normal: { every: 3.9, two: 5, aim: 8 }, hard: { every: 3.1, two: 3, aim: 6.5 } },
};

// against the dragon: the bow swings on for s seconds after a touch while the body is nearer than reach (m), at rate (rad/s), until
// it points outward by out; a helm that turns the yacht faster than helm (rad/s) picks the side
export const SLIDE = { s: 1.5, reach: 12, rate: 2.2, out: 0.25, helm: 0.1 };

let built = null;
export function dragonCourse() {
  if (built) return built;
  const control = [];
  for (let k = 0; k < 16; k++) { const a = DRAGON.startA + (k * 2 * Math.PI) / 16; control.push([Math.cos(a) * DRAGON.R, Math.sin(a) * DRAGON.R]); }
  built = buildCourse({ key: DRAGON.key, name: DRAGON.name, world: DRAGON.world, sea: DRAGON.sea, laps: 1, control, halfWidth: DRAGON.halfWidth, cornerGates: false,
    extraGates: [{ s: 60, lat: 0, width: 2 * DRAGON.halfWidth }], ramps: [], arena: true, scenery: { islands: 7, liner: 0, cargo: 0, tug: 0, sails: 3, towers: 1 } });
  return built;
}
export function bossSettings(course, { tune = 'cruise' } = {}) {
  return { laps: 1, sea: { ...DRAGON.sea }, boats: [{ name: 'You', tune, ai: null }], player: 0, band: 0, grid: 'back', free: true };
}
// Medals. gold: won with at most one hit taken (hull of 4 or more) and inside the gold time; silver: won with at least two parts
// of the hull left and inside the silver time; bronze: any other win. The times are PROVISIONAL, one pair per difficulty, and
// come from the stand-in pilot, not from people. The swimming Worldbearer made the fight about 2.4x longer than 0.18.0 (pilot
// median win 223-237 s against 89-107 s), so the old gold time of 120 s could not be reached by anyone (0 of 30 pilot runs).
// Rule used: take the seeds 1..10 stand-in wins at each difficulty and find the times at which the share of gold and of silver
// equals what the same pilot earned on the live 0.18.0 (gold 7/3/1 and silver 3/5/4 of 10 at easy/normal/hard):
//   gold time   = the k-th fastest win with a hull of 4 or more (k = 7, 3, 1), rounded up to 0.1 s;
//   silver time = the (k+s)-th fastest win with a hull of 2 or more (k+s = 10, 8, 5), rounded up to 0.1 s.
// Everything else is unchanged: hull rules, the fight itself and its scales. Replace these with times from people (Vera's or
// the owner's play) when there are some; tests/boss.test.mjs re-derives them from the pilot and fails if they drift.
// Derived again by the same rule for build 0.19.2 (2026-12-17): the dragon lets go of the yacht and the boss aims closer on Normal.
export const BOSS_MEDAL_TIMES = Object.freeze({
  easy: Object.freeze({ gold: 229.3, silver: 235.5 }),
  normal: Object.freeze({ gold: 226, silver: 230.8 }),
  hard: Object.freeze({ gold: 226.1, silver: 235.8 }),
});
export function bossMedal(won, hull, time, difficulty = 'normal') {
  if (!won) return null;
  const m = BOSS_MEDAL_TIMES[difficulty] || BOSS_MEDAL_TIMES.normal;
  return hull >= BOSS.hull - 1 && time <= m.gold ? 'gold' : hull >= 2 && time <= m.silver ? 'silver' : 'bronze';
}

export class Boss {
  constructor(race, { difficulty = 'normal', seed = 9 } = {}) {
    this.kind = 'boss'; this.race = race; this.difficulty = BOSS.levels[difficulty] ? difficulty : 'normal'; this.level = BOSS.levels[this.difficulty];
    this.rnd = mulberry(seed);
    this.crystals = CRYSTALS.map((c) => ({ ...c, hp: BOSS.crystalHp, on: true, hitT: -9 }));
    this.shells = []; for (let i = 0; i < 28; i++) this.shells.push({ on: false, x: 0, z: 0, vx: 0, vz: 0, t: 0, life: 0 });
    this.fires = []; for (let i = 0; i < 6; i++) this.fires.push({ on: false, x: 0, z: 0, t: 0, x0: DRAGON.boss.x, y0: DRAGON.boss.y, z0: DRAGON.boss.z });
    this.open = 0;                                   // how far along ORDER the fight is
    this.total = this.crystals.length; this.broken = 0; this.hull = BOSS.hull; this.over = false; this.won = false; this.endT = null;
    this.cool = 0; this.lock = -1; this.shots = 0; this.hits = 0; this.taken = 0; this.dodged = 0; this.nextFire = 4; this.agroundT = -1e9; this.slide = { t: -1e9, k: 0 }; this.throwT = -9;
    this.me = race.boats[race.player >= 0 ? race.player : 0]; this.me.boostE = BOSS.boost0;
    this.body = DRAGON.body.map((c) => ({ ...c })); this.head = {}; this.swellScale = 1; this.moveWorld(0);
    this.auto = { target: -1, away: false, dodge: 0 };
  }
  applyPose() {
    fromBody(DRAGON.boss, this.pose, this.head);
    this.head.y = DRAGON.boss.y + this.pose.heave;
    this.crystals.forEach((c, i) => fromBody(CRYSTALS[i], this.pose, c));
    this.body.forEach((c, i) => fromBody(DRAGON.body[i], this.pose, c));
  }
  moveWorld(t) {
    this.pose = swimPose(t);
    this.applyPose();
    const b = this.me;
    if (!b) return;
    const shift = bossClearanceShift(this.body, this.crystals, this.head, b.x, b.y || 0, b.z);
    if (!shift.pushed) return;
    this.pose.x += shift.x; this.pose.z += shift.z; this.pose.heave += shift.y;
    this.applyPose();
  }
  ev(e) { this.race.events.push(e); }
  get openCrystal() { return this.open < ORDER.length ? this.crystals[ORDER[this.open]] : null; }
  // One step, right after race.step().
  step() {
    const race = this.race, b = this.me, T = race.lapT;
    if (!this.over) this.moveWorld(T);
    if (race.racing && !this.over) {
      const dx = b.x - this.pose.x, dz = b.z - this.pose.z, r = Math.max(1, Math.hypot(dx, dz));
      const impulse = crestAt(b.x, b.z, this.pose, T) * 0.85 * DT * (this.swellScale ?? 1);
      b.vx += impulse * dx / r; b.vz += impulse * dz / r;
    }
    this.keepOut(b);
    if (!race.racing) return;
    if (!this.over) { b.boostE = Math.min(BOOST.max, b.boostE + BOSS.boostRegen * DT); this.cannon(b); this.throwFire(b, T); }
    this.stepShells(T); this.stepFires(b);
    if (!this.over && (this.broken >= this.total || this.hull <= 0 || T > BOSS.capS)) {
      this.over = true; this.won = this.broken >= this.total; this.endT = T; this.lock = -1;
      this.ev({ type: 'bossEnd', won: this.won, broken: this.broken, total: this.total, hull: this.hull });
      race.playerDone();
    }
  }
  // The dragon is solid, and a bow that points into it swings round to run along it. The yacht bounces off at every touch, so the
  // swing goes on between the touches for as long as it lies against the body (SLIDE), and always to the one side that the first
  // touch chose: where the bow already pointed, or where the helm goes. (Up to build 0.19.1 the bow turned only in the steps of a
  // touch, about a degree each, and in the notch between two circles each circle turned it the other way: a yacht that nobody
  // steered could lie there for more than two minutes.)
  keepOut(b) {
    const S = this.slide, now = this.race.t; let v = 0, near = null, gap = SLIDE.reach;
    for (const c of this.body) {
      const rad = c.r + 4.5, dx = b.x - c.x, dz = b.z - c.z, d = Math.hypot(dx, dz); if (d < 1e-6) continue;
      if (d - rad < gap) { gap = d - rad; near = c; }
      if (d >= rad) continue;
      const nx = dx / d, nz = dz / d, vn = b.vx * nx + b.vz * nz;
      b.x = c.x + nx * rad; b.z = c.z + nz * rad;
      if (vn < 0) { b.vx -= vn * nx * 1.2; b.vz -= vn * nz * 1.2; v = Math.max(v, -vn); }
      if (now - S.t > SLIDE.s) S.k = 0;                          // a new hit: its side is chosen below
      S.t = now;
    }
    if (near && now - S.t <= SLIDE.s) {
      const dx = b.x - near.x, dz = b.z - near.z, d = Math.hypot(dx, dz), nx = dx / d, nz = dz / d, fx = -Math.sin(b.h), fz = Math.cos(b.h);
      if (fx * nx + fz * nz < SLIDE.out) {
        const along = (k) => wrapA(Math.atan2(nz * k - nx * 0.3, nx * k + nz * 0.3) - b.h);   // the turn that is left to run along the body on side k, a little outward
        if (Math.abs(b.r) > SLIDE.helm) S.k = Math.sign(b.r) === Math.sign(along(1)) ? 1 : -1;
        else if (!S.k) S.k = fz * nx - fx * nz >= 0 ? 1 : -1;
        b.h = wrapA(b.h + clamp(along(S.k), -SLIDE.rate * DT, SLIDE.rate * DT));
      }
    }
    if (v > 1.5 && this.race.t - this.agroundT > 0.6) { this.agroundT = this.race.t; this.ev({ type: 'aground', v }); }
  }
  // the bow cannon: the nearest crystal that still glows, inside the range and the cone
  cannon(b) {
    this.cool -= DT;
    const bx = b.x - Math.sin(b.h) * 5, bz = b.z + Math.cos(b.h) * 5;
    let best = -1, bs = 1e9;
    for (const c of this.crystals) {
      if (!c.on || c !== this.openCrystal) continue;
      const dx = c.x - bx, dz = c.z - bz, d = Math.hypot(dx, dz); if (d > BOSS.range) continue;
      const rel = Math.abs(wrapA(Math.atan2(-dx, dz) - b.h)); if (rel > BOSS.cone) continue;
      if (d + rel * 40 < bs) { bs = d + rel * 40; best = c.i; }
    }
    this.lock = best;
    if (best < 0 || this.cool > 0) return;
    const c = this.crystals[best], sh = this.shells.find((q) => !q.on); if (!sh) return;
    const next = swimPose(this.race.lapT + Math.hypot(c.x - bx, c.z - bz) / BOSS.shellV), lead = {};
    fromBody(CRYSTALS[c.i], next, lead);
    const ah = Math.atan2(-(lead.x - bx), lead.z - bz) + (this.rnd() - 0.5) * 2 * BOSS.spread, d = Math.hypot(c.x - bx, c.z - bz);
    sh.on = true; sh.x = bx; sh.z = bz; sh.vx = -Math.sin(ah) * BOSS.shellV; sh.vz = Math.cos(ah) * BOSS.shellV; sh.t = 0; sh.life = d / BOSS.shellV + 0.1;
    this.cool = 1 / BOSS.rate; this.shots++;
    this.ev({ type: 'shot', x: bx, z: bz });
  }
  stepShells(T) {
    for (const sh of this.shells) {
      if (!sh.on) continue;
      sh.x += sh.vx * DT; sh.z += sh.vz * DT; sh.t += DT;
      let hit = null;
      for (const c of this.crystals) if (c.on && c === this.openCrystal && (c.x - sh.x) ** 2 + (c.z - sh.z) ** 2 < BOSS.hitR * BOSS.hitR) { hit = c; break; }
      if (hit) {
        sh.on = false; this.hits++; hit.hp--; hit.hitT = T;
        if (hit.hp <= 0) { hit.on = false; this.broken++; this.open++; this.me.boostE = Math.min(BOOST.max, this.me.boostE + BOSS.boostCrystal); }
        this.ev({ type: 'crystal', c: hit.i, x: hit.x, z: hit.z, broken: !hit.on, left: this.total - this.broken, next: this.openCrystal ? this.openCrystal.i : -1 });
      } else if (sh.t >= sh.life) { sh.on = false; this.ev({ type: 'splash', x: sh.x, z: sh.z }); }
    }
  }
  // the boss throws: at where the yacht will be when the fire lands, give or take his aim; two at once late in the fight
  throwFire(b, T) {
    if (T < this.nextFire) return;
    this.nextFire = T + this.level.every; this.throwT = T;
    const n = this.broken >= this.level.two ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const f = this.fires.find((q) => !q.on); if (!f) break;
      const lead = BOSS.fireS * (k === 0 ? 1 : 0.55), ang = this.rnd() * 2 * Math.PI, err = this.level.aim * this.rnd();
      f.x0 = this.head.x; f.y0 = this.head.y + 32; f.z0 = this.head.z;
      f.on = true; f.t = 0; f.x = b.x + b.vx * lead + Math.cos(ang) * err; f.z = b.z + b.vz * lead + Math.sin(ang) * err;
      this.ev({ type: 'throw', f: this.fires.indexOf(f), x: f.x, z: f.z });
    }
  }
  stepFires(b) {
    for (const f of this.fires) {
      if (!f.on) continue;
      f.t += DT; if (f.t < BOSS.fireS) continue;
      f.on = false;
      const d = Math.hypot(b.x - f.x, b.z - f.z), hit = d < BOSS.fireR && !this.over;
      if (hit) { this.hull--; this.taken++; b.vx *= BOSS.hitKeep; b.vz *= BOSS.hitKeep; } else if (!this.over && d < BOSS.fireR * 2.5) this.dodged++;
      this.ev({ type: 'fire', x: f.x, z: f.z, hit, hull: this.hull });
    }
  }
  // seconds until fire f lands, or -1
  fireLeft(f) { return f.on ? BOSS.fireS - f.t : -1; }
  // ---------- a stand-in for a player: runs at the nearest crystal, turns away when close, and swerves when fire is on its way to
  // where it is heading. For the tests (can the boss be beaten, is a yacht nobody steers sunk), the film and the test switch. ----------
  pilot(out) {
    const b = this.me, A = this.auto;
    { const oc = this.openCrystal, t = oc ? oc.i : -1; if (A.target !== t) { A.target = t; A.away = false; } }
    let tx = b.x - Math.sin(b.h) * 50, tz = b.z + Math.cos(b.h) * 50;
    if (A.target >= 0) {
      const c = this.crystals[A.target], d = Math.hypot(c.x - b.x, c.z - b.z);
      if (d < 34) A.away = true; else if (d > 78) A.away = false;
      if (A.away) { const ox = c.x - this.pose.x, oz = c.z - this.pose.z, o = Math.hypot(ox, oz) || 1; tx = c.x + (ox / o) * 120; tz = c.z + (oz / o) * 120; }   // straight out from the dragon
      else { tx = c.x; tz = c.z; }
      // never straight through the dragon: go round along the swimming body, in the pose's local frame
      const co = Math.cos(this.pose.yaw), si = Math.sin(this.pose.yaw);
      const dx = b.x - this.pose.x, dz = b.z - this.pose.z;
      const lx = co * dx - si * dz, lz = si * dx + co * dz;
      const local = CRYSTALS[c.i];
      const here = Math.atan2(lz / 340, lx / 640), goal = Math.atan2(local.z / 340, local.x / 640);
      const turn = wrapA(goal - here);
      if (Math.abs(turn) > 0.64) {
        const ahead = here + Math.sign(turn) * 0.54, target = {};
        fromBody({ x: 640 * Math.cos(ahead), z: 340 * Math.sin(ahead) }, this.pose, target);
        tx = target.x; tz = target.z;
      }
    }
    let rel = wrapA(Math.atan2(-(tx - b.x), tz - b.z) - b.h);
    // fire on its way to where the yacht will be: swerve and boost
    // (away from the side the fire will land on, and it keeps the turn until its path is well clear: a first version turned
    // back at once and sailed into the fire it had just avoided)
    let dodge = 0;
    for (const f of this.fires) { if (!f.on) continue; const left = BOSS.fireS - f.t, px = b.x + b.vx * left, pz = b.z + b.vz * left;
      if (Math.hypot(px - f.x, pz - f.z) < BOSS.fireR + (A.dodge ? 14 : 6)) dodge = A.dodge || (wrapA(Math.atan2(-(f.x - b.x), f.z - b.z) - b.h) > 0 ? -1 : 1); }
    A.dodge = dodge; const danger = dodge !== 0;
    out.steer = Math.round(clamp(danger ? dodge : rel * 2.4, -1, 1) * 100) / 100 || 0;
    out.brake = 0;                                             // speed is what keeps the fire off: wide turns, never the brake
    out.boost = danger && b.boostE > 14 ? 1 : 0;
    return out;
  }
  summary() {
    const rd = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
    return { level: DRAGON.key, difficulty: this.difficulty, total: this.total, saved: this.broken, lost: this.total - this.broken, won: this.won, hull: Math.max(0, this.hull), taken: this.taken,
      time: this.endT === null ? null : rd(this.endT, 2), shots: this.shots, hits: this.hits, medal: this.over ? bossMedal(this.won, this.hull, this.endT, this.difficulty) : null, finished: this.over };
  }
}

// A whole fight with the stand-in at the wheel (steer false: nobody steers). Returns the Boss.
export function autoBoss({ difficulty = 'normal', seed = 9, steer = true, tune = 'cruise', maxS = 300 } = {}) {
  const c = dragonCourse(), race = new Race(bossSettings(c, { tune }), c), B = new Boss(race, { difficulty, seed }), inp = { steer: 0, brake: 0, boost: 0 };
  const steps = Math.round(maxS / DT);
  for (let i = 0; i < steps && !B.over; i++) { if (steer) B.pilot(inp); race.step(inp.steer, inp.brake, inp.boost); B.step(); race.events.length = 0; }
  return B;
}
