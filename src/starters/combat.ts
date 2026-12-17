import type { MotionOperator, MotionProgram } from "../engine/MotionProgram";
import type { Intensity } from "../engine/RigCalibration";
import { restArm, score, strength } from "./score";

// Orthodox guard. The lead glove sits farther out, the rear elbow stays
// tucked in, and the chin follows the target as the shoulders turn.
type Arm = Extract<MotionOperator, { type: "pose_arm" }>;
const lead: Arm = {
  type: "pose_arm", side: "left", forward: 60, outward: -23, shoulderYaw: -8,
  shoulderRoll: -4, upperArmRoll: -3, flex: 96, elbowPlane: -9,
};
const rear: Arm = {
  type: "pose_arm", side: "right", forward: 60, outward: -25, shoulderYaw: 9,
  shoulderRoll: -7, upperArmRoll: -8, flex: 110,
};

function guard(duration: number, intensity: Intensity, entry: number) {
  const power = strength(intensity);
  const { at, plan } = score(duration, {
    phrasing: { version: 1, accent: .12, sway: 0, bounce: .12 },
    coordination: .38, clearance: .5, relaxation: 0, steadyHead: true,
  });
  // Give the center an explicit previous location so every transfer uses
  // one uninterrupted track while the planted legs solve independently.
  let offset = { right: 0, up: 0, forward: 0 };
  let time = 0;
  function transfer(end: number, right: number, up: number, forward: number, yaw: number) {
    const from = offset;
    offset = { right: right * power, up: up * power, forward: forward * power };
    at(time, end,
      { type: "place_body", from, offset, continuous: true },
      { type: "pose_pelvis", yaw: yaw * power, continuous: true });
    time = end;
  }
  function turn(start: number, end: number, yaw: number, pitch: number, roll: number) {
    at(start, end,
      { type: "pose_torso", yaw, pitch, roll },
      { type: "pose_head", yaw: -yaw, pitch: 7 - pitch, roll: -roll, neckShare: .44 });
  }
  function settle(end: number) {
    transfer(end, -.32, -.58, .63, 8);
  }
  at(0, entry, { type: "place_foot", side: "left", contact: "step",
    offset: { right: -.73 * power, up: 0, forward: 1.53 * power } });
  at(0, entry, { ...lead, from: restArm }, { ...rear, from: restArm },
    { type: "hand_shape", side: "both", shape: "fist" });
  transfer(entry * .8, .42, -.32, .02, 4);
  turn(0, entry, 12, 6, 0);
  return { at, plan, power, transfer, turn, settle };
}

export function stance(duration: number, intensity: Intensity): MotionProgram {
  const { plan, transfer, turn, settle } = guard(duration, intensity, .46);
  transfer(.63, -.46, -.72, .74, 10);
  turn(.46, .79, 15, 8, -2);
  settle(.84);
  return plan;
}

export function jab(duration: number, intensity: Intensity): MotionProgram {
  const { at, plan, power, transfer, turn, settle } = guard(duration, intensity, .25);
  // Push off the rear leg and turn the lead shoulder through the target.
  // Reserve a little elbow bend even at maximum extension.
  transfer(.4, -.22, -.53, .59, 10);
  transfer(.6, -.67, -.48, 1.07, 14);
  turn(.25, .49, 14 + 5 * power, 4, 5 * power);
  // Keep the strike quick without going under the compiler's 100 ms
  // minimum joint span when the Builder compresses the whole clip.
  const strike = Math.max(.14, .1 / duration);
  at(.49 - strike, .49,
    { type: "pose_arm", side: "left", forward: 85, outward: -2,
      shoulderRoll: 10, upperArmRoll: -49, flex: 45 - 22 * power, elbowPlane: -4 },
    { type: "pose_wrist", side: "left", twist: 40 });
  at(.49, .49 + strike * 1.25, lead, { type: "pose_wrist", side: "left", twist: 0 });
  turn(.49, .82, 12, 6, 0);
  settle(.9);
  return plan;
}

export function uppercut(duration: number, intensity: Intensity): MotionProgram {
  const { at, plan, power, transfer, turn, settle } = guard(duration, intensity, .25);
  // Coil over the rear knee, drive the hips up first, then scoop with a
  // bent arm. Keep the other glove protecting the cheek through recovery.
  transfer(.4, .22, -1.08, .35, 13);
  turn(.25, .45, 17, 13, 7 * power);
  at(.25, .45, { type: "pose_arm", side: "right", forward: 29, outward: -25,
    shoulderYaw: 3, shoulderRoll: -6, upperArmRoll: -9, flex: 103 });
  transfer(.61, -.44, -.26, .92, -6);
  turn(.45, .65, -12 * power, 1, -4 * power);
  at(.45, .66,
    { type: "pose_arm", side: "left", forward: 60, outward: -25,
      shoulderYaw: -9, shoulderRoll: -9, upperArmRoll: 9, flex: 110, elbowPlane: 2 },
    { type: "pose_arm", side: "right", forward: 73 + 10 * power, outward: -17,
      shoulderYaw: 5, shoulderRoll: -2, upperArmRoll: 17, flex: 75, elbowPlane: 2 },
    { type: "pose_wrist", side: "right", twist: 40 });
  at(.66, .9, lead, rear, { type: "pose_wrist", side: "right", twist: 0 });
  turn(.65, .93, 12, 6, 0);
  settle(.96);
  return plan;
}
