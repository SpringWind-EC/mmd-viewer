import { test } from "node:test";
import assert from "node:assert/strict";
import { bow, peace, wave } from "../src/starters/gestures.ts";
import { makeRig } from "./helpers/motion-rig.mjs";
import { cycles } from "./helpers/choreography-metrics.mjs";

const rig = makeRig();
const levels = ["mild", "medium", "strong"];
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

function planted(rows) {
  for (const { p, sole } of rows) {
    for (const side of ["左", "右"]) {
      assert.ok(sole[side] > 0 && sole[side] < 0.06);
      for (const part of ["heel", "toe"]) {
        const name = side + part;
        assert.ok(distance(p[name], rows[0].p[name]) < 1e-4);
      }
    }
  }
}

test("friendly wave makes two full right wrist cycles and lowers, even at minimum duration", () => {
  for (const duration of [0.5, 3]) {
    let range = 0;
    for (const level of levels) {
      const plan = wave(duration, level);
      const { startTime, endTime } = plan.operators.find(o => o.type === "oscillate");
      const rows = rig.run(plan, duration === 0.5 ? 240 : 30, false);
      planted(rows);
      const result = cycles(rows, "right", startTime, endTime);
      assert.equal(result.cycles, 2);
      assert.ok(result.returned && result.range > range);
      range = result.range;
      const wrists = result.extrema.map(({ t }) => {
        const { p } = rig.sample(t, false);
        assert.ok(p.右手首[1] > p.右肩[1] + 0.6);
        assert.ok(p.左手首[1] < p.左肩[1] - 4);
        return p.右手首[0];
      });
      if (duration === 3) {
        assert.ok(wrists[1] - wrists[0] > 0.35 && wrists[3] - wrists[2] > 0.35);
      }
      const end = rows.at(-1).p;
      assert.ok(end.右手首[1] < end.右肩[1] - 4);
      assert.ok(distance(end.右手首, rows[0].p.右手首) < 1e-4);
    }
  }
});

test("bow shifts hips back, pauses, and returns upright at each depth", () => {
  let depth = 1;
  for (const level of levels) {
    const rows = rig.run(bow(3, level), 30, false);
    planted(rows);
    const start = rows[0].p, mid = rows[45].p;
    assert.ok(mid.頭[2] - start.頭[2] > depth);
    depth = mid.頭[2] - start.頭[2];
    assert.ok(mid.頭[1] < start.頭[1] - 0.2);
    assert.ok(mid.センター[2] < start.センター[2] - 0.3);
    for (const { p } of rows.slice(41, 53)) assert.ok(distance(p.頭, mid.頭) < 1e-4);
    assert.ok(distance(rows.at(-1).p.頭, start.頭) < 1e-4);
  }
});

test("peace sign holds a visible V beside the face, with ring and little fingers curled", () => {
  for (const level of levels) {
    const rows = rig.run(peace(2, level), 30, false);
    planted(rows);
    const p = rows.at(-1).p;
    assert.ok(p.右手首[0] < p.頭[0] - 1.4 && p.右手首[2] > p.頭[2] + 1);
    assert.ok(Math.abs(p.右手首[1] - p.頭[1]) < 1);
    assert.ok(p.右人指３[0] - p.右中指３[0] > 0.45);
    for (const tip of [p.右人指３, p.右中指３]) assert.ok(tip[1] - p.右手首[1] > 1.5);
    for (const tip of [p.右薬指３, p.右小指３]) assert.ok(distance(tip, p.右手首) < 1);
    for (const { p: held } of rows.slice(39)) {
      for (const name of ["頭", "右手首", "右人指３", "右中指３"])
        assert.ok(distance(held[name], p[name]) < 1e-4);
    }
  }
});
