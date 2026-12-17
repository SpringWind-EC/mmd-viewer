import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { Quaternion, Vector3 } from "three";
import { compileMotionPlan } from "../src/engine/MotionCompiler.ts";
import { fitMotion, refineContacts, refineWrists } from "../src/engine/MotionFitting.ts";
import { buildMotionTracks } from "../src/engine/MotionTracks.ts";
import { VMDExporter } from "../src/engine/VMDExporter.ts";
import { Parser } from "three/examples/jsm/libs/mmdparser.module.js";
import { makeRig, readVmd, passage } from "./helpers/motion-rig.mjs";
import { physical, compare, motionRates, controllerRates } from "./helpers/motion-metrics.mjs";

const center = {
  type: "travel_path",
  target: "center",
  points: [
    [0, 0, -1, 0],
    [0.45, 0.5, -1.2, 0.3],
    [1, 1, -1.1, 0],
  ],
};
const ankle = {
  type: "travel_path",
  target: "leftFootIk",
  points: [
    [0, 0, 0, 0],
    [0.65, 0.33, 0.4, 0.5],
    [1, 0.3, 0, 0.6],
  ],
};
const look = {
  type: "turn_path",
  target: "head",
  points: [
    [0, 0, 0, 0],
    [0.6, 0, 24, 0],
    [1, 0, 24, 0],
  ],
};
const compile = (...operators) => compileMotionPlan({ duration: 2, operators });
test("a still reference produces a standalone rest path", () => {
  const pose = fitMotion(compile());
  assert.equal(pose.operators.length, 1);
  const track = buildMotionTracks(compileMotionPlan(pose));
  for (const t of [0, 0.5, 1, 1.75, 2]) assert.equal(track.sample("センター", t).position.length(), 0);
});
const near = (a, b, tol = 1e-7) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

test("path controls use character axes, respect holds and never translate a child toe twice", () => {
  const alone = buildMotionTracks(compile(center));
  const combined = buildMotionTracks(compile(center, ankle, look));
  assert.ok(!combined.names.has("左つま先ＩＫ"));
  for (let i = 0; i <= 240; i++) {
    const t = i / 120;
    near(alone.sample("センター", t).position.distanceTo(combined.sample("センター", t).position), 0);
    if (t >= 1.2)
      near(
        combined
          .sample("頭", t)
          .rotation.angleTo(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (-24 * Math.PI) / 180)),
        0,
      );
  }
  near(combined.sample("左足ＩＫ", 1.3).position.distanceTo(new Vector3(-0.33, 0.4, 0.5)), 0);
});

test("invalid paths fail before creating a motion", () => {
  for (const points of [
    [],
    [[0, 0, 0, 0]],
    [
      [0, 0, 0, 0],
      [0, 1, 1, 1],
      [1, 0, 0, 0],
    ],
    [
      [0, 0, 0, 0],
      [1, 0, Infinity, 0],
    ],
    [
      [0, 0, 0, 0],
      [1, 0, 41, 0],
    ],
  ]) {
    assert.throws(() => compile({ ...center, points }), /Invalid controller path/);
  }
  assert.throws(() => compile({ ...center, target: "head" }), /Invalid controller path/);
});

test("a fitted path retains rotation direction through the quaternion seam", () => {
  const source = compile({ type: "turn_body", from: 0, yaw: 320 });
  const fitted = fitMotion(source);
  const track = buildMotionTracks(compileMotionPlan(fitted));
  let last = 0;
  for (let i = 1; i <= 120; i++) {
    const q = track.sample("全ての親", i / 60).rotation;
    let angle = -2 * Math.atan2(q.y, q.w);
    if (angle < 0) angle += Math.PI * 2;
    assert.ok(angle >= last - 1e-5 && angle - last < 0.2);
    last = angle;
  }
  near(last, (320 * Math.PI) / 180, 0.04);
});

test("independent path timing survives a JSON reload and a 30 Hz VMD round trip", () => {
  const plan = { duration: 2, operators: [center, ankle, look] };
  const before = compileMotionPlan(plan);
  const after = compileMotionPlan(JSON.parse(JSON.stringify(plan)));
  assert.deepEqual(after, before);
  const bytes = VMDExporter.export(after);
  const motion = passage(new Parser().parseVmd(bytes.buffer, true).motions, 0, 60);
  const a = buildMotionTracks(before),
    b = buildMotionTracks(motion);
  for (let i = 0; i <= 60; i++)
    for (const name of a.names) {
      const x = a.sample(name, i / 30),
        y = b.sample(name, i / 30);
      near(x.rotation.angleTo(y.rotation), 0, 1e-6);
      near(x.position.distanceTo(y.position), 0, 1e-6);
    }
});

test(
  "sparse observations retain a short toe-off and sustained double support",
  { skip: !existsSync("public/NoCommercial.vmd") || !existsSync("public/models/cyrene.pmx") },
  () => {
    const rig = makeRig(),
      motions = readVmd("public/NoCommercial.vmd");
    const solve = (plan) => rig.run(plan, 30, false);
    for (const first of [600, 3310]) {
      const source = passage(motions, first, first + 69);
      const input = { ...source, keyframes: source.keyframes.filter((_, i) => i % 3 === 0) };
      const fitted = refineContacts(fitMotion(input), rig.run(input), solve);
      const check = physical(rig.run(source), rig.run(fitted), first);
      for (const foot of Object.values(check)) {
        assert.equal(foot.extra.length + foot.misses, 0);
        assert.ok(foot.penetration.max < 0.05 && foot.ik.max < 0.1);
      }
      if (first === 3310) assert.ok(check.左.contactMs.max <= 34);
    }
  },
);

test(
  "reference fit improves solved poses and timing without an extra step",
  {
    skip: !existsSync("public/NoCommercial.vmd") || !existsSync("public/models/cyrene.pmx"),
  },
  () => {
    const rig = makeRig();
    const source = passage(readVmd("public/NoCommercial.vmd"), 2505, 2607);
    const reference = rig.run(source);
    const solve = (plan) => rig.run(plan, 30, false);
    const coarse = compare(reference, solve(fitMotion(source, true)), rig.height);
    const optimized = refineWrists(refineContacts(fitMotion(source), reference, solve), reference, solve);
    assert.ok(optimized.operators.length < 70);
    assert.ok(optimized.operators.every((o) => o.points.length <= 24));
    const rows = rig.run(optimized);
    const match = compare(reference, rows, rig.height);
    assert.ok(match.position.mean < coarse.position.mean * 0.5);
    assert.ok(match.poseMs.mean < coarse.poseMs.mean && match.poseMs.max <= 101);
    assert.ok(match.heightPercent.mean < 1 && match.rotation.mean < 2);
    assert.ok(match.hands.max < 0.5 && match.feet.max < 0.4);
    const rates = motionRates(reference, rows);
    assert.equal(rates.stops.length, 0);
    assert.ok(rates.acceleration.max < 1.1 * motionRates(reference, reference).acceleration.max);
    assert.ok(controllerRates(rig.load(optimized)).linearJoin.max < 0.005);
    for (const side of Object.values(physical(reference, rows))) {
      assert.equal(side.extra.length + side.misses + side.kneeFlips.length, 0);
      assert.ok(side.contactMs.max <= 34);
      assert.ok(side.penetration.max < 0.04 && side.lift.max < 0.05 && side.ik.max < 0.07);
    }
  },
);
