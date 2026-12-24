// World Dragon fixed-seed replay. The stand-in pilot is the input script, and it does not draw from the fight seed,
// so the recorded steer/brake/boost tape replays on a new Boss with the same seed.
// Golden buckets: tests/fixtures/boss-replay.json
// Regenerate: REGEN_SIM_FIXTURES=1 node --test tests/boss.test.mjs
// There is no ammo or flare stock. Hull is the rationed resource. The cannon draws from a fixed shell pool.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Boss, dragonCourse, bossSettings, BOSS, autoBoss, swimPose, CRYSTALS, SWELL, crestAt, swellComfortScale, dampVrHeave, vrCameraFromSwell, VR_SWELL_SCALE, VR_SWELL_HEAVE_MAX, PLAYER_CLEARANCE, minBossGap, bossClearanceShift, DRAGON_XR, dragonXrRigPose, dampedRideY, XR_RIDE_Y_SCALE, XR_HEAD_Y_AMP_MAX, parseSwellQuery, toggleSwell, swellLabel, xrSwellButtonDown, bossMedal, BOSS_MEDAL_TIMES } from '../src/sim/boss.mjs';
import { Race, DT } from '../src/sim/race-sim.mjs';
import { trace, traceBody, assertSameTrace, matchFixture, tickBound, secondsTicks, BUCKET_TICKS } from './sim-trace.mjs';

const FIXTURE = new URL('./fixtures/boss-replay.json', import.meta.url);
const SCRIPT = { difficulty: 'normal', seed: 9, steer: true };

function bossState(B, race) {
  const b = B.me;
  return {
    hull: B.hull, broken: B.broken, shots: B.shots, hits: B.hits, taken: B.taken,
    won: B.won, over: B.over, t: race.lapT, bx: b.x, bz: b.z, bh: b.h, boostE: b.boostE,
  };
}

function runBoss({ difficulty, seed, steer = true, maxTicks, tape = null }) {
  const course = dragonCourse();
  const race = new Race(bossSettings(course), course);
  const B = new Boss(race, { difficulty, seed });
  const inp = { steer: 0, brake: 0, boost: 0 };
  const tr = trace({
    maxTicks,
    step(i) {
      if (tape) {
        const s = tape[i];
        inp.steer = s.steer; inp.brake = s.brake; inp.boost = s.boost;
      } else if (steer) B.pilot(inp);
      const input = { steer: inp.steer, brake: inp.brake, boost: inp.boost };
      race.step(inp.steer, inp.brake, inp.boost);
      B.step();
      const events = race.events.slice();
      race.events.length = 0;
      const state = bossState(B, race);
      const problem = B.hull < 0 ? { hull: B.hull } : null;
      return { over: B.over, t: race.lapT, input, eventCount: events.length, state, problem, record: { events, state } };
    },
    row(s) { return { hull: s.hull, ammo: null, flares: null, broken: s.broken }; },
  });
  tr.summary = B.summary();
  tr.won = B.won;
  tr.steps = race.step_;
  return tr;
}

test('stand-in replay matches the golden trace, a restart matches, and the steer tape replays', () => {
  const maxTicks = tickBound(BOSS.capS);
  const live = runBoss({ ...SCRIPT, maxTicks });
  const again = runBoss({ ...SCRIPT, maxTicks });
  const fromTape = runBoss({ ...SCRIPT, maxTicks: live.tape.length, tape: live.tape });
  assert.equal(live.over, true);
  assert.equal(live.steps, live.ticks);
  assert.equal(live.problems.length, 0, JSON.stringify(live.problems[0]));
  assertSameTrace(live, again);
  assertSameTrace(live, fromTape);
  assert.deepEqual(live.summary, again.summary);
  assert.deepEqual(live.summary, fromTape.summary);
  assert.deepEqual(live.summary, autoBoss({ difficulty: 'normal', seed: 9, steer: true, maxS: 300 }).summary());
  matchFixture(FIXTURE, {
    regen: 'REGEN_SIM_FIXTURES=1 node --test tests/boss.test.mjs',
    about: 'Stand-in pilot on the Worldbearer. One bucket is 120 ticks (1s). hash is sha256 of the JSON lines of events and state in that bucket, with every number rounded to 1e-4 so Node 22 and Node 24 agree. ammo and flares are null: this fight has neither stock. Regenerate on Node 22 with the regen command. Do not edit by hand.',
    sim: 'boss',
    bucketTicks: BUCKET_TICKS,
    script: SCRIPT,
    ticks: live.ticks,
    digest: live.digest,
    buckets: live.buckets,
    summary: live.summary,
  });
});

test('the same steer script with another seed changes the trace', () => {
  const maxTicks = secondsTicks(12);
  const live = runBoss({ difficulty: 'normal', seed: 9, steer: true, maxTicks });
  const otherStandIn = runBoss({ difficulty: 'normal', seed: 10, steer: true, maxTicks });
  const otherTape = runBoss({ difficulty: 'normal', seed: 10, steer: false, maxTicks: live.tape.length, tape: live.tape });
  assert.notEqual(live.digest, otherStandIn.digest);
  assert.notEqual(live.digest, otherTape.digest);
  assert.notEqual(JSON.stringify(traceBody(live)), JSON.stringify(traceBody(otherTape)));
});

// Measured on Node 24 with the swimming SIZE=5 fight: easy and normal seed 9 win (220.41 s / 229.42 s).
// Hard seed 9 loses (4 crystals, hull 0 at 177.48 s). Hard seed 1 wins (227.52 s, hull 5).
const WIN_SCRIPT = { easy: 9, normal: 9, hard: 1 };
for (const difficulty of ['easy', 'normal', 'hard']) {
  test(`boss ${difficulty}: the stand-in wins under the cap, which is only a runaway net, and a restart matches`, () => {
    const maxTicks = tickBound(BOSS.capS);
    const seed = WIN_SCRIPT[difficulty];
    const won = runBoss({ difficulty, seed, steer: true, maxTicks });
    const restart = runBoss({ difficulty, seed, steer: true, maxTicks });
    assert.equal(won.over, true);
    assert.equal(won.won, true);
    assert.ok(won.ticks <= maxTicks, `safety net ${maxTicks}, ran ${won.ticks}`);
    assert.equal(won.problems.length, 0, JSON.stringify(won.problems[0]));
    assert.ok(won.summary.hull >= 0);
    assertSameTrace(won, restart);
    assert.deepEqual(won.summary, restart.summary);
  });

  test(`boss ${difficulty}: nobody at the wheel loses under the cap with hull at least 0`, () => {
    const maxTicks = tickBound(BOSS.capS);
    const lost = runBoss({ difficulty, seed: 9, steer: false, maxTicks });
    assert.equal(lost.over, true);
    assert.equal(lost.won, false);
    assert.ok(lost.ticks <= maxTicks, `safety net ${maxTicks}, ran ${lost.ticks}`);
    assert.equal(lost.problems.length, 0, JSON.stringify(lost.problems[0]));
    assert.equal(lost.summary.finished, true);
    assert.ok(lost.summary.hull >= 0);
  });
}

// Seeds 1 through 40, hard, stand-in at the wheel. Two fires can land on one tick and step hull by 2,
// so a yacht on 1 hull ends at -1. summary() clamps that to 0. Up to build 0.19.1 seed 13 ended so (the stand-in lay pinned against
// the dragon). Since 0.19.2 the dragon lets go and none of the 40 does, so the test after this one makes the two landings itself.
const SWEEP = Array.from({ length: 40 }, (_, i) => i + 1);

function watchBoss(seed) {
  const course = dragonCourse();
  const race = new Race(bossSettings(course), course);
  const B = new Boss(race, { difficulty: 'hard', seed });
  const inp = { steer: 0, brake: 0, boost: 0 };
  const maxTicks = tickBound(BOSS.capS);
  let minHull = B.hull, ticks = 0;
  for (; ticks < maxTicks && !B.over; ticks++) {
    B.pilot(inp);
    race.step(inp.steer, inp.brake, inp.boost); B.step(); race.events.length = 0;
    if (B.hull < minHull) minHull = B.hull;
  }
  return { ticks, over: B.over, won: B.won, minHull, summaryHull: B.summary().hull, maxTicks };
}

test('boss hard seeds 1..40: every fight finishes, and the raw hull never ends below 0', () => {
  const negative = [];
  for (const seed of SWEEP) {
    const row = watchBoss(seed);
    assert.equal(row.over, true, `seed ${seed} did not finish`);
    assert.ok(row.ticks <= row.maxTicks, `seed ${seed} safety net ${row.maxTicks}, ran ${row.ticks}`);
    assert.ok(row.minHull >= -1, `seed ${seed} hull ${row.minHull}`);
    assert.ok(row.summaryHull >= 0, `seed ${seed} summary hull ${row.summaryHull}`);
    if (row.minHull < 0) {
      negative.push(seed);
      assert.equal(row.minHull, -1, `seed ${seed}`);
      assert.equal(row.summaryHull, 0, `seed ${seed}`);
      assert.equal(row.won, false, `seed ${seed}`);
    }
  }
  assert.deepEqual(negative, []);
});

test('two fires that land on one tick on a yacht with 1 hull: the raw hull is -1, the summary says 0 and the fight is lost', () => {
  const course = dragonCourse(), race = new Race(bossSettings(course), course), B = new Boss(race, { difficulty: 'hard', seed: 1 });
  for (let i = 0; i < secondsTicks(4); i++) { race.step(0, 0, 0); B.step(); race.events.length = 0; }
  B.hull = 1; B.nextFire = 1e9;
  B.fires.forEach((f, i) => { f.on = i < 2; f.t = BOSS.fireS; f.x = B.me.x; f.z = B.me.z; });
  race.step(0, 0, 0); B.step();
  assert.equal(B.hull, -1); assert.equal(B.over, true); assert.equal(B.won, false);
  assert.equal(B.summary().hull, 0); assert.equal(B.summary().medal, null);
});

test('the Worldbearer pose changes over time, follows swimPose, and keeps six crystals', () => {
  const course = dragonCourse();
  const race = new Race(bossSettings(course), course);
  const B = new Boss(race, { difficulty: 'normal', seed: 9 });
  assert.equal(CRYSTALS.length, 6);
  assert.equal(B.crystals.length, 6);
  assert.equal(B.total, 6);
  const at0 = swimPose(0);
  assert.equal(B.pose.x, at0.x);
  assert.equal(B.pose.z, at0.z);
  assert.equal(B.pose.yaw, at0.yaw);
  const ticks = secondsTicks(8);
  const inp = { steer: 0, brake: 0, boost: 0 };
  for (let i = 0; i < ticks && !B.over; i++) {
    race.step(inp.steer, inp.brake, inp.boost);
    B.step();
  }
  const want = swimPose(race.lapT);
  assert.equal(B.crystals.length, 6);
  assert.ok(Math.hypot(B.pose.x - at0.x, B.pose.z - at0.z) > 1, `pose did not translate: ${JSON.stringify(B.pose)}`);
  assert.ok(Math.abs(B.pose.x - want.x) < 1e-9 && Math.abs(B.pose.z - want.z) < 1e-9 && Math.abs(B.pose.yaw - want.yaw) < 1e-9);
  assert.ok(B.crystals.every((c, i) => c.i === i));
});

test('in VR the camera rig takes no swell pitch or roll, and heave stays within the damped cap', () => {
  const dt = 1 / 120;
  for (const comfort of ['on', 'off']) {
    let heave = 0;
    for (let i = 0; i < 120 * 40; i++) {
      const t = i * dt, pose = swimPose(t);
      const raw = crestAt(pose.x + 40, pose.z + 40, pose, t) * swellComfortScale({ xr: true, comfort });
      heave = dampVrHeave(heave, raw, dt);
      const cam = vrCameraFromSwell(heave);
      assert.equal(cam.pitch, 0);
      assert.equal(cam.roll, 0);
      assert.ok(Math.abs(cam.heave) <= VR_SWELL_HEAVE_MAX + 1e-12, `heave ${cam.heave} comfort ${comfort} t ${t}`);
    }
  }
  const full = vrCameraFromSwell(SWELL.height);
  assert.equal(full.pitch, 0);
  assert.equal(full.roll, 0);
  assert.equal(full.heave, VR_SWELL_HEAVE_MAX);
});

test('the comfort switch reduces swell amplitude in VR and leaves non-VR unchanged', () => {
  assert.equal(swellComfortScale({ xr: false, comfort: 'on' }), 1);
  assert.equal(swellComfortScale({ xr: false, comfort: 'off' }), 1);
  assert.equal(swellComfortScale({ xr: true, comfort: 'off' }), 1);
  assert.equal(swellComfortScale({ xr: true, comfort: 'on' }), VR_SWELL_SCALE);
  assert.ok(VR_SWELL_SCALE > 0 && VR_SWELL_SCALE < 1);
  const pose = swimPose(12), x = pose.x + 80, z = pose.z + 80, t = 12;
  const full = crestAt(x, z, pose, t), reduced = full * swellComfortScale({ xr: true, comfort: 'on' });
  assert.ok(Math.abs(full) > 1e-6, 'sample should sit in the swell');
  assert.ok(Math.abs(reduced) < Math.abs(full));
  assert.ok(Math.abs(reduced - full * VR_SWELL_SCALE) < 1e-12);
});

test('boss parts stay at least 1.3 m from the player across a sampled fight, and a too-close start is pushed out', () => {
  const course = dragonCourse();
  const race = new Race(bossSettings(course), course);
  const B = new Boss(race, { difficulty: 'normal', seed: 9 });
  const inp = { steer: 0, brake: 0, boost: 0 };
  const maxTicks = tickBound(BOSS.capS);
  let minGap = Infinity, ticks = 0;
  for (; ticks < maxTicks && !B.over; ticks++) {
    B.pilot(inp);
    race.step(inp.steer, inp.brake, inp.boost);
    B.step();
    race.events.length = 0;
    const gap = minBossGap(B.body, B.crystals, B.head, B.me.x, B.me.y || 0, B.me.z);
    if (gap < minGap) minGap = gap;
    assert.ok(gap + 1e-9 >= PLAYER_CLEARANCE, `tick ${ticks} gap ${gap}`);
  }
  assert.equal(B.over, true);
  assert.ok(minGap + 1e-9 >= PLAYER_CLEARANCE, `min gap ${minGap}`);

  const race2 = new Race(bossSettings(course), course);
  const C = new Boss(race2, { difficulty: 'normal', seed: 9 });
  C.me.x = C.crystals[0].x; C.me.y = C.crystals[0].y || 0; C.me.z = C.crystals[0].z;
  C.moveWorld(race2.lapT);
  const gap = minBossGap(C.body, C.crystals, C.head, C.me.x, C.me.y || 0, C.me.z);
  assert.ok(gap + 1e-9 >= PLAYER_CLEARANCE, `forced crystal overlap gap ${gap}`);
  const inside = { x: C.body[0].x, y: 0, z: C.body[0].z };
  const shift = bossClearanceShift(C.body, C.crystals, C.head, inside.x, inside.y, inside.z);
  assert.equal(shift.pushed, true);
  const moved = C.body.map((c) => ({ x: c.x + shift.x, y: 0, z: c.z + shift.z, r: c.r }));
  const crystals = C.crystals.map((c) => ({ x: c.x + shift.x, y: (c.y || 0) + shift.y, z: c.z + shift.z }));
  const head = { x: C.head.x + shift.x, y: C.head.y + shift.y, z: C.head.z + shift.z };
  assert.ok(minBossGap(moved, crystals, head, inside.x, inside.y, inside.z) + 1e-9 >= PLAYER_CLEARANCE);
});

test('the Worldbearer XR rig keeps a fixed horizon and only the damped heave', () => {
  const boat = { x: 10, y: 0.8, z: -4, h: 0.3, rideY: 0.8, camHeave: VR_SWELL_HEAVE_MAX };
  const p = dragonXrRigPose(boat, DRAGON_XR);
  assert.equal(p.pitch, 0);
  assert.equal(p.roll, 0);
  assert.equal(p.yaw, Math.PI - boat.h);
  assert.ok(Math.abs(p.y - (dampedRideY(boat.rideY) + DRAGON_XR.floor + VR_SWELL_HEAVE_MAX)) < 1e-12);
  const cap = vrCameraFromSwell(SWELL.height);
  const high = dragonXrRigPose({ ...boat, camHeave: cap.heave }, DRAGON_XR);
  assert.equal(high.pitch, 0);
  assert.equal(high.roll, 0);
  assert.ok(high.y - dampedRideY(boat.rideY) - DRAGON_XR.floor <= VR_SWELL_HEAVE_MAX + 1e-12);
});

test('the dragon level exposes the shared WebXR entry, and a session uses the rig clearance point', async () => {
  const { readFileSync } = await import('node:fs');
  const main = readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../css/game.css', import.meta.url), 'utf8');
  assert.match(main, /const dragonOn = /);
  assert.match(main, /const xrLevelOn = \(\) => deckOn\(\) \|\| dragonOn\(\)/);
  assert.match(main, /if \(XR\.on \|\| !XR\.ok \|\| !xrLevelOn\(\)\) return/);
  assert.match(main, /askXr\(\);/);
  assert.match(main, /classList\.add\('rescue', 'dragon'\)/);
  assert.match(main, /F\.kind !== 'deck' && F\.kind !== 'boss'/);
  assert.match(css, /#hud:not\(\.deck\):not\(\.dragon\) #h-vr/);
  const course = dragonCourse();
  const race = new Race(bossSettings(course), course);
  const B = new Boss(race, { difficulty: 'normal', seed: 9 });
  race.step(0, 0, 0); B.step();
  const rig = dragonXrRigPose({ x: B.me.x, y: B.me.y || 0, z: B.me.z, h: B.me.h, rideY: B.me.y || 0, camHeave: 0 }, DRAGON_XR);
  const gap = minBossGap(B.body, B.crystals, B.head, rig.x, rig.y, rig.z);
  assert.ok(gap + 1e-9 >= PLAYER_CLEARANCE, `rig gap ${gap}`);
  const shift = bossClearanceShift(B.body, B.crystals, B.head, rig.x, rig.y, rig.z);
  assert.equal(shift.pushed, false);
});

test('in Comfort, the Worldbearer XR rig Y vertical amplitude stays within the damped bound', () => {
  assert.equal(XR_RIDE_Y_SCALE, 0.35);
  const course = dragonCourse();
  const race = new Race(bossSettings(course), course);
  const B = new Boss(race, { difficulty: 'normal', seed: 9 });
  B.swellScale = swellComfortScale({ xr: true, comfort: 'on' });
  const inp = { steer: 0, brake: 0, boost: 0 };
  const ticks = Math.round(60 / DT);
  let camH = 0, minY = Infinity, maxY = -Infinity, minRide = Infinity, maxRide = -Infinity;
  for (let i = 0; i < ticks && !B.over; i++) {
    B.pilot(inp);
    race.step(inp.steer, inp.brake, inp.boost);
    B.step();
    race.events.length = 0;
    const b = B.me;
    const rideY = b.y || 0;
    const sY = crestAt(b.x, b.z, B.pose, race.lapT) * B.swellScale;
    camH = dampVrHeave(camH, sY, DT);
    const cam = vrCameraFromSwell(camH);
    const p = dragonXrRigPose({ x: b.x, y: rideY, z: b.z, h: b.h, rideY, camHeave: cam.heave }, DRAGON_XR);
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    if (rideY < minRide) minRide = rideY;
    if (rideY > maxRide) maxRide = rideY;
  }
  const amp = (maxY - minY) / 2;
  const rideAmp = (maxRide - minRide) / 2;
  assert.ok(rideAmp > 0.2, `base rideY should carry wave motion, half-amp ${rideAmp}`);
  assert.ok(amp <= XR_HEAD_Y_AMP_MAX + 1e-12, `Comfort rig-Y half-amp ${amp} m exceeds ${XR_HEAD_Y_AMP_MAX} m (p2p ${maxY - minY} m)`);
});

test('parseSwellQuery and toggleSwell keep Comfort as the default and accept Full aliases', () => {
  assert.equal(parseSwellQuery(undefined), null);
  assert.equal(parseSwellQuery(''), null);
  assert.equal(parseSwellQuery('maybe'), null);
  assert.equal(parseSwellQuery('on'), 'on');
  assert.equal(parseSwellQuery('Comfort'), 'on');
  assert.equal(parseSwellQuery('off'), 'off');
  assert.equal(parseSwellQuery('FULL'), 'off');
  assert.equal(toggleSwell('on'), 'off');
  assert.equal(toggleSwell('off'), 'on');
  assert.equal(toggleSwell(undefined), 'off');
  assert.equal(swellLabel('on'), 'VR swell: Comfort');
  assert.equal(swellLabel('off'), 'VR swell: Full');
  assert.equal(swellLabel(undefined), 'VR swell: Comfort');
});

test('xrSwellButtonDown reads B/Y (xr-standard buttons[5]) and ignores the trigger', () => {
  assert.equal(xrSwellButtonDown([]), false);
  assert.equal(xrSwellButtonDown([{ gamepad: { buttons: [{ pressed: true }] } }]), false);
  assert.equal(xrSwellButtonDown([{ gamepad: { buttons: [null, null, null, null, null, { pressed: true, value: 1 }] } }]), true);
  assert.equal(xrSwellButtonDown([{ gamepad: { buttons: [null, null, null, null, null, { pressed: false, value: 0 }] } }]), false);
  assert.equal(xrSwellButtonDown([
    { gamepad: { buttons: [null, null, null, null, null, { pressed: false, value: 0 }] } },
    { gamepad: { buttons: [null, null, null, null, null, { pressed: true, value: 1 }] } },
  ]), true);
});

test('the Worldbearer WebXR path toggles swell on B/Y and honours a ?swell query', async () => {
  const { readFileSync } = await import('node:fs');
  const main = readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8');
  const stageSrc = readFileSync(new URL('../src/view/stage.mjs', import.meta.url), 'utf8');
  assert.match(main, /parseSwellQuery\(Q\.get\('swell'\)\)/);
  assert.match(main, /function pollXrSwellToggle\(\)/);
  assert.match(main, /pollDragonStick\(\); pollXrSwellToggle\(\)/);
  assert.match(main, /xrSwellButtonDown\(xrSources\(\)\)/);
  assert.match(main, /function toggleXrSwell\(\)/);
  assert.match(main, /s\.swell = toggleSwell\(s\.swell\)/);
  assert.match(main, /stage\.setXrCue/);
  assert.match(stageSrc, /setXrCue\(text, ms = 2200\)/);
  assert.match(stageSrc, /tickXrCue\(now\)/);
});

test('a ?swell query is for this load only: saveNow writes the saved value back until Settings or B/Y picks one', async () => {
  const { readFileSync } = await import('node:fs');
  const main = readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8');
  assert.match(main, /G\.swellSaved = settings\(\)\.swell; G\.swellQuery = false;/);
  assert.match(main, /if \(G\.swellQuery\) settings\(\)\.swell = G\.swellSaved;/);
  assert.match(main, /if \(k === 'swell'\) G\.swellQuery = false;/);
  assert.match(main, /const s = settings\(\); G\.swellQuery = false;/);
});

// ---- medal times (PROVISIONAL, from the stand-in pilot; see the comment above BOSS_MEDAL_TIMES) ----
// The same pilot (autoBoss, maxS 300, seeds 1..10) earned this many medals on the live 0.18.0 (origin/main 32bde759, build 03fa7436):
const LIVE_0180 = { easy: { gold: 7, silver: 3 }, normal: { gold: 3, silver: 5 }, hard: { gold: 1, silver: 4 } };
const up01 = (x) => Math.ceil(x * 10 - 1e-9) / 10;

test('bossMedal: a loss has no medal; gold needs at most one hit and the gold time; silver needs two parts left and the silver time', () => {
  for (const d of ['easy', 'normal', 'hard']) {
    const m = BOSS_MEDAL_TIMES[d];
    assert.ok(m.gold < m.silver, `${d}: gold time is faster than silver time`);
    assert.equal(bossMedal(false, 5, 10, d), null);
    assert.equal(bossMedal(true, BOSS.hull, m.gold, d), 'gold');
    assert.equal(bossMedal(true, BOSS.hull - 1, m.gold, d), 'gold');
    assert.equal(bossMedal(true, BOSS.hull - 2, m.gold, d), 'silver', 'two hits is not gold');
    assert.equal(bossMedal(true, BOSS.hull, m.gold + 0.01, d), 'silver', 'a hair over the gold time is silver');
    assert.equal(bossMedal(true, 2, m.silver, d), 'silver');
    assert.equal(bossMedal(true, 1, m.silver, d), 'bronze', 'one part left is bronze');
    assert.equal(bossMedal(true, BOSS.hull, m.silver + 0.01, d), 'bronze', 'a hair over the silver time is bronze');
  }
  assert.equal(bossMedal(true, BOSS.hull, BOSS_MEDAL_TIMES.normal.gold, 'nope'), 'gold', 'an unknown difficulty reads as normal');
  assert.equal(bossMedal(true, BOSS.hull, BOSS_MEDAL_TIMES.normal.gold), 'gold', 'the difficulty argument defaults to normal');
});

test('the provisional medal times are re-derived from the pilot (seeds 1..10) and give the live 0.18.0 medal shares', () => {
  for (const d of ['easy', 'normal', 'hard']) {
    const wins = [];
    for (let seed = 1; seed <= 10; seed++) { const B = autoBoss({ difficulty: d, seed, maxS: 300 }); if (B.won) wins.push({ hull: B.hull, t: B.endT }); }
    const g = LIVE_0180[d].gold, s = LIVE_0180[d].silver;
    const goldPool = wins.filter((w) => w.hull >= BOSS.hull - 1).map((w) => w.t).sort((a, b) => a - b);
    const silverPool = wins.filter((w) => w.hull >= 2).map((w) => w.t).sort((a, b) => a - b);
    assert.equal(BOSS_MEDAL_TIMES[d].gold, up01(goldPool[g - 1]), `${d} gold time = ${g}-th fastest win with hull >= 4`);
    assert.equal(BOSS_MEDAL_TIMES[d].silver, up01(silverPool[g + s - 1]), `${d} silver time = ${g + s}-th fastest win with hull >= 2`);
    const medals = wins.map((w) => bossMedal(true, w.hull, w.t, d));
    assert.equal(medals.filter((m) => m === 'gold').length, g, `${d} gold share`);
    assert.equal(medals.filter((m) => m === 'silver').length, s, `${d} silver share`);
    assert.equal(medals.filter((m) => m === 'bronze').length, wins.length - g - s, `${d} bronze is the rest of the wins`);
  }
});
