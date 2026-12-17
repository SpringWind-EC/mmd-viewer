import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3, Quaternion } from "three";
import { decodeChoreography } from "../server/src/choreography.ts";
import { planSchema } from "../server/src/plan-schema.ts";
import { completePlan, planContext, segmentsOf } from "../src/engine/PlanChain.ts";
import { makeRig } from "./helpers/motion-rig.mjs";
import { cycles, winding } from "./helpers/choreography-metrics.mjs";
import { contactEvents, controllerRates } from "./helpers/motion-metrics.mjs";
import { benchmark, scripts } from "./helpers/movement-fixtures.mjs";
import { score, cue, step, arm, wave } from "./helpers/choreography-fixtures.mjs";

const rig = makeRig(),
  plan = (result, p = null) => completePlan(p, decodeChoreography({ result }, planContext(p)).plan);
const dist = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
const near = (a, b, tol = 1e-5) => assert.ok(Math.abs(a - b) < tol, a + " vs " + b);
function joins(times) {
  for (const t of times) {
    const [l, m, r] = [-0.0001, 0, 0.0001].map((h) => rig.sample(t + h, false).p);
    for (const n of Object.keys(l)) {
      assert.ok(dist(l[n], r[n]) < 0.006, n + " pose at " + t);
      assert.ok(
        Math.hypot(...l[n].map((v, i) => (v - 2 * m[n][i] + r[n][i]) * 1e4)) < 0.05,
        n + " velocity at " + t,
      );
    }
  }
}
test("quarter turn, step and wave compose on both sides, at both tempos", () => {
  for (const d of [6, 4])
    for (const mirrored of [false, true]) {
      const intent = benchmark(d, "natural", mirrored),
        p = plan(intent),
        m = rig.load(p);
      const s = mirrored ? "左" : "右",
        h = mirrored ? "右" : "左";
      assert.equal(m.duration, d);
      const rows = rig.run(m, 120, false);
      near(winding(rows).signed, mirrored ? -90 : 90);
      const a = rows[30 * d],
        b = rows[54 * d],
        foot = s + "足首D";
      const local = new Vector3(...b.p[foot])
        .sub(new Vector3(...a.p[foot]))
        .applyQuaternion(new Quaternion(...a.q.全ての親).invert());
      near(local.z, 1.3);
      near(local.x, 0);
      assert.deepEqual(
        contactEvents(rows, s).map((x) => x.kind),
        ["release", "land", "release", "land"],
      );
      assert.equal(contactEvents(rows, h).length, 2);
      for (const r of rows.slice(54 * d))
        for (const side of [s, h]) {
          assert.ok(r.sole[side] > 0.0 && r.sole[side] < 0.06);
          for (const n of ["toe", "heel"]) near(dist(r.p[side + n], b.p[side + n]), 0);
        }
      for (const { p } of rows.slice(d * 72, d * 102)) {
        assert.ok(p[h + "手首"][1] - p[h + "肩"][1] > 0.3);
        assert.ok(p[s + "手首"][1] - p[s + "肩"][1] < -2);
      }
      const w = cycles(rows, mirrored ? "right" : "left", 0.6 * d, 0.85 * d);
      assert.equal(w.extrema.length, 4);
      assert.equal(w.cycles, 2);
      assert.ok(w.returned);
      for (const side of [s, h]) {
        const { p } = rows.at(-1);
        assert.ok(p[side + "手首"][1] - p[side + "肩"][1] < -5);
      }
      joins(intent.events.slice(1).map((e) => e.start));
      assert.ok(controllerRates(m).linearJoin.max < 0.001);
    }
});
test("a reach during a step preserves the pause and the final two waves", () => {
  const r = rig.run(plan(scripts.overlap[1]), 120, false);
  for (const row of r.slice(360, 433)) for (const n in row.p) near(dist(row.p[n], r[360].p[n]), 0);
  assert.equal(cycles(r, "left", 3.6, 5.1).cycles, 2);
});
test("walk alternates past support, pointing folds the other fingers and transition releases them", () => {
  const p = plan(scripts.flow[1]),
    ops = p.operators;
  assert.deepEqual(
    ops.filter((o) => o.type === "place_foot").map((o) => [o.side, o.offset.forward]),
    [
      ["left", 0.6],
      ["right", 1.2],
      ["left", 1.8],
    ],
  );
  const r = rig.run(p, 30, false);
  const hand = r[115].p;
  assert.ok(hand.左人指３[0] > hand.左手首[0] + 0.6);
  assert.ok(dist(hand.左中指３, hand.左手首) < dist(hand.左人指３, hand.左手首));
  assert.ok(dist(r.at(-1).p.左中指３, r.at(-1).p.左手首) > 1.5);
  assert.equal(contactEvents(r, "左").length, 4);
});
test("a dance maintains knee continuity across the compiler cut and full negative winding", () => {
  const p = plan(scripts.dance[1]);
  const r = rig.run(p, 30, false);
  near(winding(r).signed, -360);
  joins([p.segments[0].duration]);
  assert.ok(p.segments[1].mechanics.phrasing.linked);
});
test("style travels in the saved operators, changing timing and coordination without losing cycles", () => {
  const points = [];
  for (const s of ["gentle", "elegant", "energetic", "playful"]) {
    const p = plan(benchmark(4, s)),
      q = planSchema.parse(JSON.parse(JSON.stringify(p)));
    assert.deepEqual(p, q);
    const rows = rig.run(q, 120, false);
    assert.equal(cycles(rows, "left", 2.4, 3.4).cycles, 2);
    for (const x of points) assert.ok(dist(x, rows[252].p.左手首) > 0.12);
    points.push(rows[252].p.左手首);
  }
});
test("a previously saved loaded stance can initiate either side of the greeting", () => {
  for (const mirror of [false, true]) {
    const start = score(1, [
      cue("shift", 0, 1, { right: mirror ? 0.5 : -0.5 }),
      cue("lean", 0, 1, { degrees: 9 }),
    ]);
    const prev = planSchema.parse(plan(start));
    const next = benchmark(4, "natural", mirror);
    next.events.splice(1, 0, cue("shift", 0, 0.65, { right: 0 }), cue("lean", 0, 0.75, { degrees: 0 }));
    const p = plan({ ...next, initial: "continue" }, prev);
    const old = rig.run(prev, 30, false),
      rows = rig.run(p, 30, false);
    assert.equal(segmentsOf(p).length, 2);
    assert.deepEqual(rows.slice(0, 31), old);
    near(winding(rows).signed, mirror ? -90 : 90);
    assert.equal(cycles(rows, mirror ? "right" : "left", 3.4, 4.4).cycles, 2);
    joins([1]);
  }
});
test("conflicting channels, stranded support, under-timed beats and out-of-bounds expansion fail", () => {
  const walk = cue("walk", 0, 2, { side: "right", stride: 0.5, steps: 3 });
  for (const events of [
    [walk, step("left", 1, 1, 2)],
    [{ ...walk, stride: 1 }],
    [{ ...walk, end: 0.45 }],
    [cue("roll", 0, 0.4, { side: "left", cycles: 3 })],
    [cue("sweep", 0, 1, { direction: "forward", side: "both" }), arm("left", "raised", 0.2, 1)],
    [cue("foot", 0, 0.5, { side: "left", height: 0.4 }), cue("transition", 0.5, 1.2)],
    [arm("left", "raised", 0, 0.7), wave("left", 2, 0.7, 2), cue("transition", 1.8, 2.8)],
    Array.from({ length: 9 }, (_, i) => cue("transition", i * 0.5, (i + 1) * 0.5)),
  ])
    assert.throws(() => plan(score(5, events)));
  assert.throws(() => plan(score(3, [walk], { feet: "planted" })), /planted/);
  assert.throws(
    () => plan(score(2, [cue("lean", 0, 1, { degrees: 10 })], { isolation: "torso" })),
    /isolation/,
  );
});

test("legacy straight-knee stance continues into a moving plan without a knee jump", () => {
  const old = { duration: 1, holdFinalPose: true, operators: [{ type: "pose_torso", pitch: 10 }] };
  const continuation = { ...benchmark(4), initial: "continue", finish: "hold" };
  const p = plan(continuation, old);
  const first = rig.run(old, 30, false);
  const next = rig.run(p, 30, false);
  assert.deepEqual(next.slice(0, 31), first);
  joins([1]);
});
test("both pointing directions are reachable and extend the index along the requested axis", () => {
  for (const direction of ["forward", "outward"]) {
    const p = plan(score(1, [cue("point", 0, 1, { side: "both", direction })]));
    const b = rig.run(p, 30, false).at(-1).p;
    for (const [s, sign] of [
      ["右", -1],
      ["左", 1],
    ]) {
      const v = new Vector3(...b[s + "人指３"]).sub(new Vector3(...b[s + "手首"]));
      assert.ok((direction === "forward" ? v.z : sign * v.x) > 1.4);
    }
  }
});
