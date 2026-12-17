import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { Parser } from 'three/examples/jsm/libs/mmdparser.module.js';
import { appendMotionProgram, compileMotionPlan } from '../src/engine/MotionCompiler.ts';
import { MotionPlayer } from '../src/engine/MotionPlayer.ts';
import { Bones } from '../src/engine/RigCalibration.ts';
import { generatedProgramSchema } from '../server/src/plan-schema.ts';

const file = readFileSync(new URL('../public/models/cyrene.pmx', import.meta.url));
const parsed = new Parser().parsePmx(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), true);

function rig() {
  const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  const bones = parsed.bones.map(({ name }) => Object.assign(new THREE.Bone(), { name }));
  parsed.bones.forEach(({ parentIndex, position }, index) => {
    const local = new THREE.Vector3(...position);
    if (parentIndex >= 0) {
      bones[parentIndex].add(bones[index]);
      local.sub(new THREE.Vector3(...parsed.bones[parentIndex].position));
    } else mesh.add(bones[index]);
    bones[index].position.copy(local);
  });
  mesh.bind(new THREE.Skeleton(bones));
  mesh.updateMatrixWorld(true);
  return mesh;
}

test('staged whole-body turns continue through a half revolution without a boundary jump', () => {
  const first = { duration: 1, holdFinalPose: true, operators: [
    { type: 'turn_body', from: 0, yaw: 90, continuous: true, startTime: 0, endTime: 1 },
  ] };
  const second = { duration: 1, continuePrevious: true, holdFinalPose: true, operators: [
    { type: 'turn_body', from: 90, yaw: 180, continuous: true, startTime: 0, endTime: 1 },
  ] };
  assert.equal(generatedProgramSchema.safeParse(second).success, true);
  assert.equal(generatedProgramSchema.safeParse({ ...second, operators: [
    { type: 'turn_body', from: 0, yaw: 180 },
  ] }).success, false);
  const firstMotion = compileMotionPlan(first);
  const motion = appendMotionProgram(firstMotion, second);
  const before = firstMotion.keyframes.at(-1)?.bones[Bones.allParent];
  const at = motion.keyframes.find(frame => frame.time === 1)?.bones[Bones.allParent];
  const after = motion.keyframes.at(-1)?.bones[Bones.allParent];
  assert.ok(before && at && after);
  const angle = (a, b) => new THREE.Quaternion(...a).angleTo(new THREE.Quaternion(...b));
  assert.ok(angle(before, at) < 1e-6, 'turn jumped at the section boundary');
  assert.ok(Math.abs(angle(at, after) - Math.PI / 2) < .01, 'second stage turned by the wrong angle');
});

test('whole-body turn carries the foot IK targets with the torso', () => {
  const mesh = rig();
  const motion = compileMotionPlan({ duration: 1, holdFinalPose: true, operators: [
    { type: 'turn_body', from: 0, yaw: 90, continuous: true, startTime: 0, endTime: 1 },
  ] }, mesh);
  const player = new MotionPlayer(mesh);
  const log = console.log;
  console.log = () => {};
  try { player.loadMotion(motion); } finally { console.log = log; }
  const root = mesh.skeleton.getBoneByName(Bones.allParent);
  const foot = mesh.skeleton.getBoneByName(Bones.rightFootIk);
  assert.ok(root && foot, 'the model must expose the shared root and foot IK bone');
  player.update(0);
  const before = foot.getWorldPosition(new THREE.Vector3()).sub(root.getWorldPosition(new THREE.Vector3()));
  player.update(1);
  const after = foot.getWorldPosition(new THREE.Vector3()).sub(root.getWorldPosition(new THREE.Vector3()));
  assert.ok(Math.abs(before.length() - after.length()) < .02, 'the root turn stretched the foot offset');
  assert.ok(after.distanceTo(before) > .1, 'the foot IK did not follow the root turn');
});
