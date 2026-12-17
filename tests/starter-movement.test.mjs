import { test } from "node:test";
import assert from "node:assert/strict";
import { crouch, run, sway } from "../src/starters/movement.ts";
import { constraintNotice } from "../src/engine/MotionTracks.ts";
import { makeRig, sides } from "./helpers/motion-rig.mjs";
import { contactEvents } from "./helpers/motion-metrics.mjs";

const rig = makeRig();
const levels = ["mild", "medium", "strong"];
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

function checkPlant(rows, side) {
  for (const { p, sole } of rows) {
    assert.ok(sole[side] > 0 && sole[side] < 0.06);
    for (const part of ["heel", "toe"]) {
      const joint = side + part;
      assert.ok(distance(p[joint], rows[0].p[joint]) < 1e-4);
    }
  }
}

test("run advances through alternating plants and flight with opposing arm drive", () => {
  for (const duration of [0.5, 2]) {
    let travel = 1;
    for (const level of levels) {
      const rows = rig.run(run(duration, level), 120 / duration, false);
      const steps = duration === 2 ? 4 : 2;
      const beat = 120 / (steps + 1);
      const events = sides.flatMap(s => contactEvents(rows, s).map(e => ({ ...e, s })));
      const lands = events.filter(e => e.kind === "land").sort((a, b) => a.i - b.i);
      assert.deepEqual(lands.map(e => e.s), ["右", "左", "右", "左", "右"].slice(0, steps + 1));
      for (let i = 1; i <= steps; i++) {
        const side = lands[i - 1].s;
        checkPlant(rows.slice(i * beat, (i + 0.7) * beat), side);
        const { p } = rows[(i - 0.25) * beat];
        const sign = side === "右" ? 1 : -1;
        assert.ok(sign * (p.右ひざD[2] - p.左ひざD[2]) > 1);
        assert.ok(sign * (p.左手首[2] - p.右手首[2]) > 2);
      }
      assert.ok(rows.some(({ sole }) => Math.min(sole.右, sole.左) > 0.2));
      assert.ok(rows.every(({ sole }) => Math.min(sole.右, sole.左) > 0));
      assert.ok(rows.every(({ p }, i) => !i || p.センター[2] >= rows[i - 1].p.センター[2]));
      const end = rows.at(-1).p;
      assert.ok(end.センター[2] - rows[0].p.センター[2] > travel);
      travel = end.センター[2] - rows[0].p.センター[2];
      for (const side of sides) {
        assert.ok(Math.abs(end[side + "足首D"][2] - rows[0].p[side + "足首D"][2] - travel) < 1e-4);
        checkPlant(rows.slice(-4), side);
      }
    }
  }
});

test("sway shifts hips, opens the matching arm and settles on two fixed soles", () => {
  let amplitude = 0.5;
  for (const level of levels) {
    const rows = rig.run(sway(4, level), 30, false);
    for (const side of sides) checkPlant(rows, side);
    for (const [i, frame] of [21, 48, 75, 101].entries()) {
      const { p } = rows[frame];
      const sign = i % 2 ? 1 : -1;
      const side = sign === 1 ? "左" : "右";
      assert.ok(p.センター[0] * sign > 0.35);
      assert.ok(p[side + "手首"][0] * sign > 5);
    }
    const peak = Math.max(...rows.map(({ p }) => p.センター[0]));
    assert.ok(peak > amplitude);
    amplitude = peak;
    for (const name of ["センター", "右手首", "左手首", "頭"])
      assert.ok(distance(rows[0].p[name], rows.at(-1).p[name]) < 1e-4);
  }
});

test("crouch sends hips back and both arms forward, absorbs the descent and holds", () => {
  let depth = 2;
  for (const level of levels) {
    const rows = rig.run(crouch(2.5, level), 30, false);
    const start = rows[0].p, end = rows.at(-1).p;
    assert.ok(start.センター[1] - end.センター[1] > depth);
    depth = start.センター[1] - end.センター[1];
    assert.ok(end.センター[2] < -1);
    assert.ok(rows[55].p.センター[1] < end.センター[1] - 0.1);
    for (const side of sides) {
      checkPlant(rows, side);
      assert.ok(end[side + "ひざD"][2] > 2);
      assert.ok(end[side + "手首"][2] > end[side + "ひざD"][2] + 0.8);
    }
    for (const name of ["センター", "右手首", "左手首", "頭"])
      assert.ok(distance(rows[72].p[name], end[name]) < 1e-4);
  }
});

test("minimum and maximum durations keep all movement intensities within leg reach", () => {
  for (const program of [run, sway, crouch])
    for (const duration of [0.5, 5])
      for (const level of levels) {
        const motion = rig.load(program(duration, level));
        assert.ok(motion.mechanics);
        assert.equal(constraintNotice(motion), null);
      }
});
