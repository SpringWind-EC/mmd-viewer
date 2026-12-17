import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appendMotionProgram, compileMotionPlan, compileMotionSequence } from '../src/engine/MotionCompiler.ts';
import { Bones } from '../src/engine/RigCalibration.ts';
import { generatedProgramSchema } from '../server/src/plan-schema.ts';

test('a quarter-second setup segment keeps its authored duration', () => {
  const setup = { duration: 0.25, holdFinalPose: true, operators: [
    { type: 'turn_body', yaw: 45, startTime: 0, endTime: 0.25 },
  ] };
  const motion = compileMotionSequence({ segments: [setup, {
    duration: 2.4, continuePrevious: true, holdFinalPose: true, operators: [
      { type: 'turn_body', from: 0, yaw: -45, continuous: true, startTime: 0, endTime: 2.4 },
    ],
  }] });
  assert.equal(motion.duration, 2.65);
  assert.ok(motion.keyframes.some((frame) => Math.abs(frame.time - 0.25) < 1e-6));
});

test('a continuing rise can release the crouch knee seed and restore center height', () => {
  const descent = { duration: 1, holdFinalPose: true, operators: [
    { type: 'place_body', offset: { right: 0, up: -3.2, forward: 0 } },
  ] };
  const rise = { duration: 1, continuePrevious: true, holdFinalPose: true, operators: [
    { type: 'place_body', offset: { right: 0, up: 3.2, forward: 0 }, releaseCrouch: true },
  ] };
  assert.equal(generatedProgramSchema.safeParse(rise).success, true);
  assert.equal(generatedProgramSchema.safeParse({ ...rise, continuePrevious: false }).success, false);
  assert.equal(generatedProgramSchema.safeParse({ ...rise, operators: [
    { ...rise.operators[0], offset: { right: 0, up: -1, forward: 0 } },
  ] }).success, false);
  const motion = appendMotionProgram(compileMotionPlan(descent), rise);
  const end = motion.keyframes.at(-1);
  assert.ok(Math.abs(end.positions[Bones.center][1]) < 0.01);
  for (const name of [Bones.rightKnee, Bones.leftKnee]) {
    const q = end.bones[name];
    assert.ok(Math.abs(q[0]) < 0.01 && Math.abs(q[1]) < 0.01 &&
      Math.abs(q[2]) < 0.01 && Math.abs(q[3] - 1) < 0.01,
    `${name} did not return from the crouch`);
  }
});

test('staged body placement preserves the center path at the phase boundary', () => {
  const first = { right: 0, up: -0.3, forward: 0 };
  const middle = { right: 0.6, up: -0.1, forward: 0.2 };
  const last = { right: 0.2, up: -0.2, forward: 0.4 };
  const program = { duration: 2, holdFinalPose: true, operators: [
    { type: 'place_body', from: first, offset: middle, continuous: true, startTime: 0, endTime: 1 },
    { type: 'place_body', from: middle, offset: last, continuous: true, startTime: 1, endTime: 2 },
  ] };
  assert.equal(generatedProgramSchema.safeParse(program).success, true);
  const motion = compileMotionPlan(program);
  const centerAt = time => motion.keyframes.find(frame => frame.time === time)?.positions?.[Bones.center];
  const near = (actual, expected) => expected.forEach((value, index) =>
    assert.ok(Math.abs(actual[index] - value) < 1e-9));
  near(centerAt(0), [0, -0.3, 0]);
  near(centerAt(1), [-0.6, -0.1, 0.2]);
  near(centerAt(2), [-0.2, -0.2, 0.4]);
});
