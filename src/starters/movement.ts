import type { PathPoint } from "../engine/MotionPath";
import type { MotionProgram } from "../engine/MotionProgram";
import type { Intensity } from "../engine/RigCalibration";
import { restArm, score, strength } from "./score";

const sides = ["right", "left"] as const;

// The feet and center share a world-space distance scale. Only a swinging
// shoe advances. Identical keys on the floor lock its position through stance.
export function run(duration: number, intensity: Intensity): MotionProgram {
  const { at, plan } = score(duration, { solveTravel: true, coordination: 0.45, balance: 0 });
  const k = strength(intensity);
  const steps = duration < 1 ? 2 : 4;
  const beat = 1 / (steps + 1);
  const stride = 2.25 * k;
  // Start behind the origin to leave room for the toes on the last plant.
  const startZ = -steps * stride * 2 / 3;
  const finishZ = startZ + steps * stride;
  const center: PathPoint[] = [[0, 0, 0, startZ], [0.38 * beat, -0.25, -0.75 * k, startZ + stride * 0.08]];
  const feet: Record<typeof sides[number], PathPoint[]> = {
    right: [[0, 0, 0, startZ]],
    left: [[0, 0, 0, startZ]],
  };

  for (let i = 1; i <= steps + 1; i++) {
    const side = i % 2 ? "right" : "left";
    const sign = side === "right" ? 1 : -1;
    const last = i > steps;
    const plant = last ? 0.965 : i * beat;
    const lift = i === 1 ? 0.18 * beat : (i - 1.25) * beat;
    const flight = plant - lift;
    const fromZ = startZ + Math.max(0, i - 2) * stride;
    const toZ = startZ + Math.min(i, steps) * stride;
    const height = (last ? 1.25 : i === 1 ? 2.1 : 3.2) * k;
    const path = feet[side];
    const x = -0.21 * sign;
    path.push(
      [lift, path.at(-1)![1], 0, fromZ],
      [lift + 0.28 * flight, -x * 0.35, height, fromZ - stride * (last ? 0.25 : 1.25)],
      [lift + 0.76 * flight, x, height * 0.65, toZ - stride * 0.15],
      [plant, x, 0, toZ],
    );
    if (duration * flight >= 0.24) {
      const tip = lift + 0.44 * flight;
      at(lift, tip, { type: "pose_ankle", side, pitch: (last ? 12 : 36) * k });
      at(tip, plant, { type: "pose_ankle", side, pitch: 0 });
    }
    if (last) break;

    // Pass over the loaded leg between flight crests. The shoulders lead
    // the opposite arm forward as the knee approaches its highest point.
    center.push(
      [plant - beat * 0.14, 0, -0.14 * k, startZ + (i - 0.65) * stride],
      [plant + beat * 0.36, 0.23 * sign, -0.93 * k, startZ + (i - 0.15) * stride],
    );
    const start = i === 1 ? 0 : plant - beat * 1.23;
    const end = plant - beat * 0.23;
    at(start, end,
      { type: "pose_spine", segment: "base", pitch: 19 * k, yaw: 13 * sign * k, roll: 3 * sign },
      { type: "pose_pelvis", yaw: -6 * sign * k },
      { type: "pose_head", pitch: -14 * k, yaw: -11 * sign * k },
    );
    for (const arm of sides) {
      const back = arm === side;
      at(start, end, {
        type: "pose_arm", side: arm, ...(i === 1 && { from: restArm }),
        forward: (back ? -25 : 46) * k, outward: -25, shoulderRoll: -9,
        flex: back ? 73 : 104, upperArmRoll: arm === "right" ? 8 : -8,
      });
    }
  }
  center.push([1, 0, -0.08, finishZ]);
  at(0, 1, { type: "travel_path", target: "center", points: center });
  for (const side of sides) {
    const points = feet[side];
    points.push([1, points.at(-1)![1], 0, finishZ]);
    at(0, 1, { type: "travel_path", target: `${side}FootIk`, points });
    at(1 - beat * 1.23, 1, { type: "pose_arm", side, ...restArm });
  }
  at(0, beat, { type: "finger", side: "both", finger: "all", curl: 0.65 });
  at(1 - beat, 1, { type: "finger", side: "both", finger: "all", curl: 0.15 });
  at(1 - beat * 1.23, 1,
    { type: "pose_spine", segment: "base", pitch: 2 },
    { type: "pose_pelvis", yaw: 0 },
    { type: "pose_head", pitch: -2 },
  );
  return plan;
}

// A soft knee pulse leads the hips across center. Let the wrists finish
// their arcs a little after the weight and rib cage change direction.
export function sway(duration: number, intensity: Intensity): MotionProgram {
  const { at, plan } = score(duration, { planted: true, coordination: 0.55 });
  const k = strength(intensity);
  const beats = duration < 1.4 ? [1, -0.9] : [0.85, -1, 1, -0.8];
  const gap = 1 / (beats.length + 0.5);
  let from = { right: 0, up: 0, forward: 0 };
  let previous = 0;
  function shift(end: number, right: number, down: number) {
    const offset = { right: right * k, up: -down * k, forward: -down * 0.25 };
    at(previous, end, { type: "place_body", from, offset, continuous: true });
    previous = end;
    from = offset;
  }
  let handTime = 0;
  for (const [i, amount] of [...beats, 0].entries()) {
    const stop = !amount;
    const end = stop ? 1 : (i + 0.7) * gap;
    const start = previous;
    const w = amount * k;
    if (duration * (end - start) >= 0.21) shift((start + end) / 2, 0, 0.52);
    shift(end, 0.8 * amount, stop ? 0 : 0.16);
    at(start, end,
      { type: "pose_pelvis", roll: 5 * w, yaw: -9 * w },
      { type: "pose_spine", segment: "base", roll: -8 * w, yaw: 13 * w, pitch: 4 * Math.abs(w) },
      { type: "pose_head", roll: 4 * w, yaw: -7 * w, pitch: -3 * Math.abs(w) },
    );
    const finish = stop ? 1 : end + 0.14 * gap;
    for (const side of sides) {
      const direction = side === "right" ? w : -w;
      const open = Math.max(0, direction);
      const fold = Math.max(0, -direction);
      at(handTime, finish, {
        type: "pose_arm", side, ...(i === 0 && { from: restArm }),
        outward: -25 + 43 * open, shoulderRoll: -10 + 9 * open,
        forward: -4 + 28 * fold + 16 * open, flex: 12 + 48 * fold + 9 * open,
        upperArmRoll: (side === "right" ? -33 : 33) * fold,
      }, { type: "pose_wrist", side, tilt: -13 * direction, bend: 9 * fold });
    }
    handTime = finish;
  }
  return plan;
}

export function crouch(duration: number, intensity: Intensity): MotionProgram {
  const { at, plan } = score(duration, { planted: true, coordination: 0.5 });
  const k = strength(intensity);
  // Send the hips back before the deep fold. The arms reach out as a
  // counterweight and soften after the knees absorb the last bit of travel.
  let from = { right: 0, up: 0, forward: 0 };
  let start = 0;
  for (const [end, drop, back, pitch] of [[0.24, 0.48, 0.42, 9], [0.73, 3.9, 1.52, 28], [0.94, 3.7, 1.45, 25]]) {
    const offset = { right: 0, up: -drop * k, forward: -back * k };
    at(start, end,
      { type: "place_body", from, offset, continuous: true },
      { type: "pose_spine", segment: "base", pitch: pitch * k },
      { type: "pose_head", pitch: -0.72 * pitch * k },
    );
    from = offset;
    start = end;
  }
  for (const side of sides) {
    at(0, 0.67, { type: "pose_arm", side, from: restArm, outward: -10, shoulderRoll: -9,
      forward: 63 + 18 * k, flex: 24 });
    at(0.67, 0.91, { type: "pose_arm", side, outward: -10, shoulderRoll: -9,
      forward: 53 + 20 * k, flex: 30 });
    at(0.1, 0.7, { type: "pose_wrist", side, bend: -10, twist: side === "right" ? -35 : 35 });
  }
  return plan;
}
