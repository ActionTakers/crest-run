// xr-entry-guard.test.mjs: the headset entry must never leave an immersive session open without a picture (a black screen in the
// headset, with the explanation hidden on the flat page). Source-level checks in the style of boss.test.mjs; the behaviour itself is
// exercised against an emulated Quest 3 by tests/emulator/xr-entry-guard.mjs (box indication, not a headset measurement).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const main = readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8');
const fn = (name) => { const i = main.indexOf(name); assert.ok(i >= 0, name + ' exists'); return main.slice(i, i + 1800); };

test('a failed headset start ends the session it was given', () => {
  const abort = fn('function abortXr(');
  assert.match(abort, /s\.end\(\)/);
  assert.match(abort, /stage\.exitXr\(\)/);
  assert.match(abort, /requestAnimationFrame\(frame\)/);
  assert.match(fn('async function enterXr'), /catch \(e\) \{ abortXr\(/);
});

test('a headset that shows no picture is given up on, not left black', () => {
  const enter = fn('async function enterXr');
  assert.match(enter, /XR\.watch = setTimeout\(/);
  assert.match(enter, /!XR\.drawn/);
  assert.match(fn('function leaveXr'), /clearTimeout\(XR\.watch\)/);
});

test('only an XRFrame counts as the first headset frame, and a logic error in the headset still draws', () => {
  assert.match(main, /function frame\(ts, xrFrame\)/);
  assert.match(main, /if \(XR\.on && !XR\.firstFrame && xrFrame\)/);
  assert.match(main, /if \(XR\.on && !XR\.drawn && xrFrame\)/);
  assert.match(main, /if \(!XR\.on\) throw e;/);
});

test('the headset path keeps its step log (STD-001 section 7)', () => {
  for (const step of ["'request'", "'session'", "'layer and space'", "'first frame'", "'first drawn frame'"]) assert.ok(main.includes(`xrMark(${step}`), step);
  assert.match(main, /Q\.get\('xrdiag'\) === '1'/);
});
