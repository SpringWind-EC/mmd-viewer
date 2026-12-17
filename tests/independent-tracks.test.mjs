import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "three";
import { Parser } from "three/examples/jsm/libs/mmdparser.module.js";
import { appendMotionProgram, compileMotionPlan, compileMotionSequence } from "../src/engine/MotionCompiler.ts";
import { MotionPlayer } from "../src/engine/MotionPlayer.ts";
import { VMDExporter } from "../src/engine/VMDExporter.ts";

import { buildMotionTracks } from "../src/engine/MotionTracks.ts";
import { rawVmdJsonToMotion } from "../src/engine/RawVmdMotion.ts";

const file = readFileSync(new URL("../public/models/cyrene.pmx", import.meta.url));
const parsed = new Parser().parsePmx(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), true);
function rig() {
  const mesh = new THREE.SkinnedMesh();
  const bones = parsed.bones.map(({ name }) => Object.assign(new THREE.Bone(), { name }));
  parsed.bones.forEach(({ parentIndex, position }, i) => {
    (bones[parentIndex] ?? mesh).add(bones[i]);
    bones[i].position.fromArray(position);
    if (parentIndex >= 0) bones[i].position.sub(new THREE.Vector3(...parsed.bones[parentIndex].position));
  });
  mesh.bind(new THREE.Skeleton(bones));
  return mesh;
}
const zero = { right: 0, up: 0, forward: 0 };
const rise = { type: "place_body", continuous: true, from: zero, offset: { ...zero, up: 0.7 } };
const foot = { type: "place_foot", side: "right", startTime: 0.4, endTime: 1.2,
  from: zero, offset: { right: 0.1, up: 0.4, forward: 0.6 } };
const turn = { type: "pose_head", yaw: 30, continuous: true, from: { yaw: 0 } };
const wrist = { type: "pose_wrist", side: "left", bend: 20, startTime: 0.22, endTime: 0.83 };
function play(operators) {
  const mesh = rig();
  const player = new MotionPlayer(mesh);
  const motion = Array.isArray(operators) ? compileMotionPlan({ duration: 1.2, operators }, mesh) : operators;
  player.loadMotion(motion);
  return (t) => {
    player.update(t);
    const bone = (name) => mesh.skeleton.getBoneByName(name);
    return { x: bone("センター").position.x - player.restPosition["センター"].x,
      y: bone("センター").position.y - player.restPosition["センター"].y,
      head: bone("頭").quaternion.clone(), foot: bone("右足ＩＫ").position.y - player.restPosition["右足ＩＫ"].y };
  };
}
const times = Array.from({ length: 145 }, (_, i) => i / 120);

test("foot timing cannot brake a continuous center rise", () => {
  const alone = play([rise]), together = play([rise, foot]);
  const error = Math.max(...times.map(t => Math.abs(alone(t).y - together(t).y)));
  assert.ok(error < 1e-8, `center drift ${error}`);
  for (const time of [0.4, 0.92]) {
    const speed = (together(time + 0.001).y - together(time - 0.001).y) / 0.002;
    assert.ok(speed > 0.5, `speed at ${time}: ${speed}`);
  }
  assert.ok(together(1).foot < together(1.2).foot);
});

test("a wrist key leaves the head turn unchanged at 120 Hz", () => {
  const alone = play([turn]), together = play([turn, wrist]);
  const error = Math.max(...times.map(t => alone(t).head.angleTo(together(t).head)));
  assert.ok(error < 1e-6, `angular error ${error}`);
});

const q = angle => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle);
const delta = 0.0001;
const near = (a, b, epsilon = 1e-6) => assert.ok(Math.abs(a - b) < epsilon, `${a} vs ${b}`);

test("sparse translation and rotation keys on the same joint remain independent", () => {
  const first = { time: 0, bones: { 頭: q(0).toArray() }, positions: { 頭: [0, 0, 0] } };
  const last = { time: 1, bones: { 頭: q(1).toArray() }, positions: { 頭: [0, 1, 0] } };
  const sample = middle => buildMotionTracks({ keyframes: [first, ...middle, last] }).sample;
  const both = sample([]), rotate = sample([{ time: 0.33, bones: { 頭: q(.7).toArray() } }]);
  const move = sample([{ time: .55, positions: { 頭: [0, .1, 0] } }]);
  for (const t of times) {
    near(both("頭", t).position.distanceTo(rotate("頭", t).position), 0);
    near(both("頭", t).rotation.angleTo(move("頭", t).rotation), 0);
  }
});

test("mixed absolute and relative keys resolve against the actual bind pose", () => {
  const mesh = rig(), bone = mesh.skeleton.getBoneByName("頭");
  bone.quaternion.copy(q(.3));
  const player = new MotionPlayer(mesh);
  const rest = bone.position.clone();
  const motion = { positionMode: "absolute", rotationMode: "delta", keyframes: [
    { time: 0, bones: { 頭: q(.1).toArray() }, positions: { 頭: rest.toArray() } },
    { time: 1, bones: { 頭: q(.8).toArray() }, rotationModes: { 頭: "absolute" },
      positions: { 頭: rest.clone().addScalar(1).toArray() } },
  ] };
  player.loadMotion(motion);
  player.update(.5);
  near(bone.quaternion.angleTo(q(.6)), 0);
  near(bone.position.distanceTo(rest.clone().addScalar(.5)), 0);
  const frame = new Parser().parseVmd(VMDExporter.export(motion, player).buffer, true).motions[15];
  near(new THREE.Quaternion(...frame.rotation).normalize().angleTo(q(.3)), 0);
  near(frame.position[2], .5);
});

test("uneven segment joins keep arm and rise velocities, then release into a still hold", () => {
  const segment = (duration, up, outward, extra = {}) => ({
    duration, ...extra, operators: [
      { ...rise, offset: { ...zero, up } },
      { type: "pose_arm", side: "right", continuous: true, outward },
    ],
  });
  const first = segment(.6, .18, 18);
  const next = segment(.9, .36, 32, { continuePrevious: true });
  const end = { duration: .8, continuePrevious: true, operators: [
    { type: "turn_body", yaw: 40, endTime: .5 },
    { type: "pose_arm", side: "right", outward: -18, endTime: .5 },
  ] };
  const motion = compileMotionSequence({ segments: [first, next, end] });
  const joined = appendMotionProgram(appendMotionProgram(compileMotionPlan(first), next), end);
  assert.deepEqual(joined, motion);
  const tracks = buildMotionTracks(JSON.parse(JSON.stringify(motion)));
  const arm = t => tracks.sample("右腕", t).rotation;
  const height = t => tracks.sample("センター", t).position.y;
  for (const value of [height, t => arm(t).angleTo(arm(0))]) {
    const incoming = (value(.6) - value(.6 - delta)) / delta;
    const outgoing = (value(.6 + delta) - value(.6)) / delta;
    assert.ok(incoming > .25);
    near(incoming, outgoing, .001);
  }
  near(height(.6), .18);
  for (const t of times) {
    near(height(1.5 + t), .54);
    near(arm(2).angleTo(arm(2 + t)), 0);
  }
  assert.ok(tracks.sample("全ての親", 1.75).rotation.angleTo(q(0)) > .1);
  near(arm(1.5).angleTo(arm(1.5 + delta)), 0);
});

test("loop seam carries signed velocity and full turns preserve winding and unit length", () => {
  const sway = play(compileMotionPlan({ duration: 1, actions: [{ type: "dance_sway" }] }));
  const tracks = buildMotionTracks(compileMotionPlan({ duration: 1, actions: [{ type: "dance_sway" }] }));
  const x = t => tracks.sample("センター", t).position.x;
  assert.ok(x(delta) / delta > .5);
  near(x(delta) / delta, -x(1 - delta) / delta, 1e-5);
  near(sway(.25).x, sway(1.25).x);
  near(sway(1 + delta).x / delta, -sway(1 - delta).x / delta, 1e-5);
  for (const yaw of [-720, 360]) {
    const motion = compileMotionPlan({ duration: 2, loop: true, operators: [{ type: "turn_body", yaw }] });
    const sample = buildMotionTracks(motion).sample;
    const at = t => sample("全ての親", t).rotation;
    let total = 0;
    for (let i = 1; i <= 240; i++) {
      const a = at((i - 1) / 120), b = at(i / 120);
      near(b.length(), 1);
      const dq = a.invert().multiply(b);
      const angle = 2 * Math.atan2(dq.y, dq.w);
      assert.ok(angle * yaw < 0);
      total += angle;
    }
    near(total, -THREE.MathUtils.degToRad(yaw));
    near(at(0).angleTo(at(delta)), at(2 - delta).angleTo(at(2)), 1e-7);
  }
});

test("opposite quaternion signs, reversals, pauses and contact intervals do not overshoot", () => {
  const motion = { keyframes: [0, .21, .8, .81, 1].map((time, i) => {
    const value = [0, .5, .5, .4, 0][i];
    return { time, bones: { 頭: q(value).toArray().map(n => i % 2 ? -n : n) },
      positions: { 頭: [0, value, 0] } };
  }) };
  const sample = buildMotionTracks(motion).sample;
  for (const t of times) {
    const { position, rotation } = sample("頭", t);
    assert.ok(position.y >= -1e-9 && position.y <= .50000001);
    near(rotation.angleTo(q(position.y)), 0);
    if (t > .21 && t < .8) near(position.y, .5);
  }
  const step = buildMotionTracks(compileMotionPlan({ duration: 1, actions: [{ type: "step_forward" }] }));
  for (const t of times) {
    if (t <= .62) near(step.sample("左足ＩＫ", t).position.length(), 0);
    if (t >= .52) near(step.sample("右足ＩＫ", t).position.distanceTo(step.sample("右足ＩＫ", 1).position), 0);
  }
});

test("VMD reimport at every frame agrees with preview through contacts and a turn", () => {
  const motion = compileMotionSequence({ segments: [
    { duration: 1.2, operators: [rise, foot, turn, wrist] },
    { duration: .25, continuePrevious: true, operators: [{ type: "turn_body", yaw: 30 }] },
  ] });
  const mesh = rig(), player = new MotionPlayer(mesh);
  player.loadMotion(motion);
  const parsed = new Parser().parseVmd(VMDExporter.export(motion, player).buffer, true);
  const reopened = rawVmdJsonToMotion({ boneFrames: parsed.motions.map(m => ({ ...m, frame: m.frameNum })) });
  const copy = new MotionPlayer(rig());
  copy.loadMotion(reopened);
  const names = new Set(parsed.motions.map(m => m.boneName));
  assert.ok(names.has("右足ＩＫ") && names.has("全ての親") && names.has("頭"));
  assert.equal(parsed.motions.length, 45 * names.size);
  let maxPosition = 0, maxAngle = 0;
  for (let i = 0; i <= 44; i++) {
    player.update(i / 30);
    copy.update(i / 30);
    for (const name of names) {
      const a = mesh.skeleton.getBoneByName(name), b = copy.mesh.skeleton.getBoneByName(name);
      maxPosition = Math.max(maxPosition, a.position.distanceTo(b.position));
      maxAngle = Math.max(maxAngle, a.quaternion.angleTo(b.quaternion));
    }
  }
  console.log({ maxPosition, maxAngle });
  assert.ok(maxPosition < 1e-6 && maxAngle < 1e-6);
  near(reopened.duration, 44 / 30);
});

test("VMD sampling emits unique frames for sub-frame keys and exceeds the former 10 MiB limit", () => {
  const keyframes = [0, .101, .102, .25].map((time, i) => ({ time, positions: { センター: [0, i, 0] } }));
  const frames = new Parser().parseVmd(VMDExporter.export({ keyframes }).buffer, true).motions;
  assert.deepEqual(frames.map(m => m.frameNum), Array.from({ length: 9 }, (_, i) => i));
  near(frames.at(-1).position[1], 3);
  const large = compileMotionSequence({ segments: Array.from({ length: 64 }, (_, i) => ({
    duration: 5, continuePrevious: i > 0, operators: ["left", "right"].flatMap(side => [
      { type: "pose_arm", side, outward: i % 2 ? -10 : 10 },
      { type: "pose_wrist", side, bend: i % 2 ? -5 : 5 },
    ]),
  })) });
  const bytes = VMDExporter.export(large);
  assert.ok(bytes.length > 10 * 1024 * 1024);
  assert.equal(bytes.length, 74 + 111 * 9601 * 10);
});

test("out-of-order turn stages inherit unwrapped yaw when from is omitted", () => {
  const { sample } = buildMotionTracks(compileMotionPlan({ duration: 2, operators: [
    { type: "turn_body", yaw: 450, startTime: 1 },
    { type: "turn_body", yaw: 270, endTime: 1 },
  ] }));
  near(sample("全ての親", 1).rotation.angleTo(q(-1.5 * Math.PI)), 0);
  let travel = 0;
  for (let i = 1; i <= 240; ++i) {
    const a = sample("全ての親", (i - 1) / 120).rotation;
    const b = sample("全ての親", i / 120).rotation;
    const step = a.invert().multiply(b);
    assert.ok(step.y < 0);
    travel += 2 * Math.atan2(-step.y, step.w);
  }
  near(travel, 2.5 * Math.PI);
});

test("lower priority center keys do not disturb a higher priority weight shift", () => {
  const weight = { type: "shift_weight", direction: "left" };
  const a = play([weight]), b = play([weight, { ...rise, startTime: .3, endTime: .9 }]);
  assert.ok(Math.abs(a(1.2).x) > .01);
  for (const t of times) near(a(t).x, b(t).x);
});

test("sparse VMD keys clamp outside the authored span and keep exact frame times", () => {
  const frame = (boneName, frame, x) => ({ boneName, frame, position: [x, 0, 0], rotation: q(0).toArray() });
  const motion = rawVmdJsonToMotion({ boneFrames: [
    frame("頭", 0, 0), frame("首", 1, 1), frame("頭", 2, 2), frame("首", 4, 3), frame("頭", 8, 0),
  ] });
  const { sample } = buildMotionTracks(motion);
  near(sample("首", 0).position.x, 1);
  near(sample("首", 8 / 30).position.x, 3);
  near(sample("首", 2.5 / 30).position.x, 2);
  assert.equal(motion.keyframes[1].time, 1 / 30);
});
