import assert from "node:assert/strict";
import { test } from "node:test";
import { Parser } from "three/examples/jsm/libs/mmdparser.module.js";
import { Quaternion, Vector3 } from "three";
import { makeRig, passage, sides } from "./helpers/motion-rig.mjs";
import { contactEvents, compare, physical } from "./helpers/motion-metrics.mjs";
import { balanceSamples } from "./helpers/balance.mjs";
import { calibrateBody } from "../src/engine/BodyCalibration.ts";
import { buildMotionTracks, constraintNotice } from "../src/engine/MotionTracks.ts";
import { appendMotionProgram } from "../src/engine/MotionCompiler.ts";
import { VMDExporter } from "../src/engine/VMDExporter.ts";
import { planSchema } from "../server/src/plan-schema.ts";

const rig = makeRig(),
  body = calibrateBody(rig.mesh);
const offset = (right = 0, up = 0, forward = 0) => ({ right, up, forward });
const step = (side = "right", duration = 2) => ({
  duration,
  operators: [
    {
      type: "place_foot",
      side,
      offset: offset(0, 0, 1.65),
      startTime: 0.2 * duration,
      endTime: 0.76 * duration,
    },
  ],
});
const dist = (a, b) => new Vector3(...a).distanceTo(new Vector3(...b));
const variation = (rows) => Math.max(...rows) - Math.min(...rows);

test("PMX measurements come from bind data, including distinct leg and shoe dimensions", () => {
  assert.ok(body.height > body.pelvis[1] && body.spine > 0);
  for (const s of sides) {
    const leg = body.legs[s];
    assert.ok(leg.footLength > leg.width && leg.width > 0);
    assert.ok(leg.thigh > 0 && leg.shin > 0 && leg.hand > 0);
    assert.ok(leg.heel[2] < 0 && leg.toe[2] > 0);
    assert.deepEqual(leg.iterations, [40, 3]);
  }
  rig.run(step());
  assert.deepEqual(calibrateBody(rig.mesh), body);
});

test("different tempos transfer load before release and preserve the toe and heel after IK", () => {
  for (const duration of [1, 1.8, 3]) {
    const plan = step("right", duration),
      rows = rig.run(plan, 120, false);
    const b = balanceSamples(rows, body);
    const events = contactEvents(rows, "右");
    assert.deepEqual(
      events.map((x) => x.kind),
      ["release", "land"],
    );
    assert.ok(b[events[0].i - 1].left > 0.68);
    assert.ok(b.at(-1).left < 0.6);
    assert.ok(variation(rows.map((x) => x.sole.右)) > 0.32);
    for (const r of rows) {
      for (const n of ["左heel", "左toe", "左足首D"]) assert.ok(dist(r.p[n], rows[0].p[n]) < 0.001);
      assert.ok(r.sole.右 >= -0.005 && r.sole.左 >= -0.005);
      assert.ok(dist(r.p.右足首D, r.p.右足ＩＫ) < 0.001);
    }
    const tracks = buildMotionTracks(rig.load(plan));
    const t = plan.operators[0].startTime;
    assert.ok(tracks.sample("右足ＩＫ", t + 0.0001).position.length() < 0.00001);
    assert.ok(Math.abs(rows.at(-1).p.右足首D[2] - rows[0].p.右足首D[2] - 1.65) < 0.001);
    assert.ok(variation(rows.map((x) => x.p.右手首[2])) > 0.35);
  }
});

test("a single grounded placement at zero reserves a lead-in, slides and isolated wrists stay intentional", () => {
  const plan = step();
  plan.operators[0].startTime = 0;
  const samples = rig.run(plan);
  assert.ok(samples[5].p.下半身[0] > 0.12 && samples[5].sole.右 < 0.06);
  plan.operators[0].contact = "slide";
  assert.ok(rig.run(plan).every((r) => r.sole.右 < 0.06));
  assert.throws(() => rig.load({ ...plan, mechanics: { planted: true } }), /planted/);
  const wrist = rig.run({ duration: 1, operators: [{ type: "pose_wrist", side: "right", tilt: 24 }] });
  for (const r of wrist)
    for (const n of ["頭", "下半身", "左手首", "右ひじ", "右足首D"]) assert.deepEqual(r.p[n], wrist[0].p[n]);
  assert.ok(dist(wrist[0].p.右中指３, wrist.at(-1).p.右中指３) > 0.3);
});

test("toe and heel rolls preserve a low point, a heel pivot preserves its anchor", () => {
  for (const [pivot, pitch] of [
    ["heel", -14],
    ["toe", 15],
    ["heel", 0],
  ]) {
    const rows = rig.run({
      duration: 1,
      operators: [{ type: "pose_ankle", side: "right", pivot, pitch, yaw: pitch ? 0 : 21 }],
    });
    for (const r of rows) assert.ok(r.sole.右 > -0.01 && r.sole.右 < 0.06);
    const last = rows.at(-1);
    if (pitch) assert.ok(last.p[pivot === "toe" ? "右heel" : "右toe"][1] > 0.28);
    else {
      const anchor = (r) =>
        new Vector3(...body.legs.右.heel)
          .applyQuaternion(new Quaternion(...r.q.右足首D))
          .add(new Vector3(...r.p.右足首D));
      assert.ok(anchor(last).distanceTo(anchor(rows[0])) < 0.001);
      assert.ok(dist(last.p.右toe, rows[0].p.右toe) > 0.28);
    }
  }
});

test("unreachable straight-leg rise reports projection, keeps leg lengths and knee hinge limits", () => {
  const p = { duration: 1.2, operators: [{ type: "place_body", from: offset(), offset: offset(0, 0.7) }] };
  const m = rig.load(p),
    tracks = buildMotionTracks(m);
  assert.match(constraintNotice(m), /Leg reach/);
  assert.ok(tracks.pelvisCorrection(1.2) < -0.65);
  const rows = rig.run(m);
  for (const s of sides) {
    const stats = physical(rows, rows)[s];
    assert.ok(stats.limbLengthDelta.max < 0.00001 && stats.ik.max < 0.0001);
    assert.deepEqual(stats.kneeFlips, []);
    for (const r of rows) {
      assert.ok(r.sole[s] < 0.05);
      const knee = tracks.sample(s + "ひざ", r.t).rotation;
      const angle = 2 * Math.atan2(knee.x, knee.w);
      assert.ok(angle >= body.legs[s].min - 1e-7 && angle <= body.legs[s].max);
    }
  }
  assert.equal(
    buildMotionTracks(rig.load({ ...p, mechanics: false })).sample("センター", 1.2).position.y,
    0.7,
  );
});

test("mirrored turns plant each supporting foot and preserve winding and duration", () => {
  for (const [degrees, duration] of [
    [90, 1.2],
    [180, 2],
    [90, 3.6],
  ]) {
    const turn = (yaw) => rig.run({ duration, operators: [{ type: "turn_body", yaw }] }, 30, false);
    const right = turn(degrees),
      left = turn(-degrees);
    assert.equal(right.at(-1).t, duration);
    const target = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (-degrees * Math.PI) / 180);
    assert.ok(new Quaternion(...right.at(-1).q.全ての親).angleTo(target) < 1e-6);
    let winding = 0;
    for (const [i, r] of right.entries()) {
      assert.ok(Math.abs(r.p.右足首D[0] + left[i].p.左足首D[0]) < 0.0001);
      assert.ok(Math.min(...Object.values(r.sole)) < 0.06);
      if (!i) continue;
      const prev = right[i - 1];
      const delta = new Quaternion(...prev.q.全ての親).invert().multiply(new Quaternion(...r.q.全ての親));
      const angle = 2 * Math.atan(delta.y / delta.w);
      assert.ok(angle < 0);
      winding += angle;
      assert.ok(sides.some((s) => dist(r.p[s + "toe"], prev.p[s + "toe"]) < 0.002));
    }
    assert.ok(Math.abs(winding + (degrees * Math.PI) / 180) < 1e-6);
    for (const s of sides) assert.equal(contactEvents(right, s).length, degrees / 45);
  }
});

test("a raised wave travels laterally through two full cycles and the free arm balances it", () => {
  const p = {
    duration: 3,
    operators: [
      { type: "move_effector", effector: "right_hand", region: "right_side_of_head", endTime: 1 },
      {
        type: "oscillate",
        axis: "horizontal",
        cycles: 2,
        amplitude: 0.56,
        effector: "right_hand",
        startTime: 1,
        endTime: 2.6,
      },
    ],
  };
  const a = rig.run(p),
    tip = a.slice(30, 79).map((r) => r.p.右中指３[0]);
  const extrema = tip.filter((v, i) => (tip[i - 1] - v) * (tip[i + 1] - v) > 0);
  assert.equal(extrema.length, 4);
  assert.ok(variation(tip) > 1 && a[42].p.右手首[1] > a[42].p.右肩[1]);
  assert.ok(variation(a.map((x) => x.p.左手首[0])) > 0.2);
  const b = rig.run({ ...p, mechanics: { stillTorso: true } });
  for (const n of ["頭", "左腕", "下半身"]) assert.ok(b.every((r) => dist(b[0].p[n], r.p[n]) < 1e-6));
});

test("guided reaches change mid-flight, retain target, and precise stops remain still", () => {
  const p = {
    duration: 2,
    mechanics: { preciseStop: true, anticipation: 0 },
    operators: [
      {
        type: "reach",
        effector: "left_hand",
        anchor: "chest",
        offset: offset(-0.3, 0.16, 0.66),
        arc: 0.7,
        startTime: 0.25,
        endTime: 1.45,
      },
    ],
  };
  const a = rig.run(p);
  p.operators[0].arc = 0;
  const b = rig.run(p);
  assert.ok(dist(a[25].p.左手首, b[25].p.左手首) > 0.2);
  assert.ok(dist(a.at(-1).p.左手首, b.at(-1).p.左手首) < 1e-5);
  for (const i of [1, 5, 45, 53]) assert.ok(dist(a[i].p.左手首, a[i < 10 ? 0 : 60].p.左手首) < 1e-6);
});

test("joined plans reopen, seek out of order, and reimport from VMD with matching soles", () => {
  const first = step("left", 1.4),
    second = { ...step("right", 1.6), continuePrevious: true };
  const sequence = planSchema.parse({ segments: [first, second] });
  const m = rig.load(sequence);
  const appended = appendMotionProgram(rig.load(first), second, rig.mesh);
  assert.deepEqual(m, appended);
  const rows = rig.run(m);
  rig.load(JSON.parse(JSON.stringify(sequence)));
  for (const i of [85, 16, 41, 42, 43, 2, 90]) assert.deepEqual(rig.sample(i / 30), rows[i]);
  const bytes = VMDExporter.export(m, rig.player);
  const frames = new Parser().parseVmd(bytes.buffer, true).motions;
  const imported = rig.run(passage(frames, 0, 90));
  const errors = compare(rows, imported, rig.height);
  assert.ok(errors.position.max < 1e-4 && errors.rotation.max < 0.001);
  for (const [i, r] of rows.entries())
    for (const s of sides) assert.ok(Math.abs(r.sole[s] - imported[i].sole[s]) < 1e-4);
});
test("a wave with an explicit return keeps both oscillations before settling", () => {
  const rows = rig.run(
    {
      duration: 3,
      holdFinalPose: false,
      operators: [
        {
          type: "move_effector",
          effector: "right_hand",
          region: "right_side_of_head",
          intensity: "mild",
          endTime: 1,
        },
        {
          type: "oscillate",
          axis: "horizontal",
          cycles: 2,
          amplitude: 0.5,
          effector: "right_hand",
          startTime: 1,
          endTime: 2.25,
        },
        { type: "pose_arm", side: "right", forward: 0, outward: 0, flex: 0, startTime: 2.25, endTime: 3 },
      ],
    },
    120,
    false,
  );
  const tips = rows.slice(120, 271).map((r) => r.p.右中指３[0]);
  assert.equal(tips.filter((v, i) => (tips[i - 1] - v) * (tips[i + 1] - v) > 0).length, 4);
  assert.ok(variation(tips) > 1);
  assert.ok(dist(rows[0].p.右手首, rows.at(-1).p.右手首) < 0.02);
});

test("authored travel paths and opted-out programs retain their original timing", () => {
  const program = {
    duration: 1,
    operators: [
      {
        type: "travel_path",
        target: "rightFootIk",
        points: [
          [0, 0, 0, 0],
          [0.4, 0.3, 0.7, 0.1],
          [1, 0.8, 0, 0],
        ],
      },
      { type: "turn_body", yaw: 45 },
    ],
  };
  assert.equal(rig.load(program).mechanics, undefined);
  assert.deepEqual(rig.run(program), rig.run({ ...program, mechanics: false }));
});

test("opted-in travel paths solve the planted leg without replacing the authored foot arc", () => {
  const plan = planSchema.parse({
    duration: 1, mechanics: { solveTravel: true },
    operators: [
      { type: "travel_path", target: "center", points: [[0,0,0,0], [.5,0,-.65,.3], [1,0,-.2,.6]] },
      { type: "travel_path", target: "rightFootIk", points: [[0,0,0,0], [.5,0,.8,.6], [1,0,0,1.2]] },
    ],
  });
  assert.ok(rig.load(plan).mechanics);
  const start = rig.sample(0), mid = rig.sample(.5), end = rig.sample(1);
  for (const pose of [mid, end]) assert.ok(dist(start.p.左足首D, pose.p.左足首D) < .001);
  assert.ok(Math.abs(mid.sole.右 - start.sole.右 - .8) < .001);
  assert.ok(Math.abs(end.p.右足首D[2] - start.p.右足首D[2] - 1.2) < .001);
  assert.throws(() => rig.load({ ...plan, mechanics: { ...plan.mechanics, planted: true } }), /planted/);
  const turn = { type: "turn_path", target: "center", points: [[0,0,0,0], [1,0,10,0]] };
  assert.equal(rig.load({ ...plan, operators: [...plan.operators, turn] }).mechanics, undefined);
});

test("shoulder follow-through preserves chest-relative wrist targets at arrival", () => {
  for (const side of ["right", "left"]) {
    const s = side === "right" ? "右" : "左";
    const right = side === "right" ? 0.32 : -0.32;
    const rows = rig.run({
      duration: 2.2,
      mechanics: { followThrough: 1 },
      operators: [
        {
          type: "reach",
          anchor: "chest",
          effector: side + "_hand",
          offset: offset(right, 0.15, 0.68),
          startTime: 0.2,
          endTime: 1.4,
        },
      ],
    });
    for (const i of [42, 46, 66]) {
      const { p, q } = rows[i];
      const leg = body.legs[s];
      const goal = new Vector3(-right, 0.15, 0.68)
        .multiplyScalar(leg.upperArm + leg.forearm)
        .applyQuaternion(new Quaternion(...q.上半身2))
        .add(new Vector3(...p.上半身2));
      assert.ok(goal.distanceTo(new Vector3(...p[s + "手首"])) < 0.001);
    }
  }
});
