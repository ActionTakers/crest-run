// World Dragon fixed-seed replay. The stand-in pilot is the input script, and it does not draw from the fight seed,
// so the recorded steer/brake/boost tape replays on a new Boss with the same seed.
// Golden buckets: tests/fixtures/boss-replay.json
// Regenerate: REGEN_SIM_FIXTURES=1 node --test tests/boss.test.mjs
// There is no ammo or flare stock. Hull is the rationed resource. The cannon draws from a fixed shell pool.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Boss, dragonCourse, bossSettings, BOSS, autoBoss, swimPose, CRYSTALS } from '../src/sim/boss.mjs';
import { Race } from '../src/sim/race-sim.mjs';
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
// so a yacht on 1 hull ends at -1. summary() clamps that to 0. Measured on Node 24 with the swimming SIZE=5 fight: only seed 13.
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

test('boss hard seeds 1..40: raw hull reaches -1 only on seed 13, and the summary clamps it to 0', () => {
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
  assert.deepEqual(negative, [13]);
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
