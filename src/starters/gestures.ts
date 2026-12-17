import type { MotionProgram } from "../engine/MotionProgram";
import type { Intensity } from "../engine/RigCalibration";
import { score, strength } from "./score";

const rest = { outward: -25, shoulderRoll: -11, forward: -3, flex: 10 };
const standing = { right: 0, up: 0, forward: 0 };

// These standing gestures specify the off hand and the counterweight explicitly.
// Keep the planted-leg solve and the shaped reach arcs, without adding a gait.
function gesture(duration: number) {
  return score(duration, {
    planted: true, coordination: 0, relaxation: 0,
    phrasing: { version: 1, accent: 0.15, sway: 0, bounce: 0 },
  });
}

function liftHand(at: ReturnType<typeof score>["at"], prep: number, arrival: number,
  offset: { right: number; up: number; forward: number }) {
  // Lead with a soft elbow. Return the shoulder to neutral before handing off
  // to the calibrated head-relative reach, which solves from that shoulder.
  at(0, prep, { type: "pose_arm", side: "right", from: rest, shoulderShare: 0,
    outward: -20, forward: 12, flex: 40 });
  at(prep, arrival, { type: "reach", effector: "right_hand", anchor: "head", offset, arc: 0.38 });
}

export function wave(duration: number, intensity: Intensity): MotionProgram {
  const { at, plan } = gesture(duration);
  const k = strength(intensity);
  // The compiler reserves at least 100 ms for each arm phase.
  const prep = Math.max(0.09, 0.1 / duration);
  const raised = Math.max(0.28, prep + 0.1 / duration);
  const offset = { right: 0.45 + 0.14 * k, up: -0.2 + 0.16 * k, forward: 0.3 };
  liftHand(at, prep, raised, offset);
  at(0, raised, { type: "hand_shape", side: "right", shape: "open" });
  at(raised, 0.72, { type: "oscillate", effector: "right_hand", axis: "horizontal",
    cycles: 2, amplitude: 0.78 * k });
  // Trace the four wrist extrema with a smaller forearm swing. If there is
  // less than 100 ms per quarter-cycle, keep the elbow on one settling arc.
  const quarter = (0.72 - raised) / 8;
  const peaks = quarter * duration >= 0.1 ? [1, 3, 5, 7] : [];
  let previous = raised;
  for (const [i, beat] of [...peaks, 8].entries()) {
    const end = raised + beat * quarter;
    const sway = beat === 8 ? 0 : (i % 2 ? -1 : 1) * 0.055 * k;
    at(previous, end, { type: "reach", effector: "right_hand", anchor: "head", arc: 0,
      offset: { ...offset, right: offset.right + sway, up: offset.up - 0.005 * beat } });
    previous = end;
  }
  at(0.72, 1, { type: "pose_arm", side: "right", ...rest });
  at(0.74, 1, { type: "hand_shape", side: "right", shape: "relaxed" });
  at(0, 0.32, { type: "pose_arm", side: "left", from: rest, ...rest, forward: -8, flex: 13 },
    { type: "place_body", from: standing, offset: { right: -0.26 * k, up: -0.1 * k, forward: 0 } });
  at(0.06, 0.38, { type: "pose_spine", segment: "lower", roll: -4 * k, yaw: -5 * k, pitch: 3 * k });
  at(0.11, 0.43, { type: "pose_head", roll: -3 * k, yaw: 5 * k, pitch: -3 * k });
  at(0.6, 0.96, { type: "place_body", offset: standing }, { type: "pose_arm", side: "left", ...rest });
  at(0.65, 0.99, { type: "pose_spine", segment: "lower", roll: 0, yaw: 0, pitch: 0 });
  at(0.7, 1, { type: "pose_head", roll: 0, yaw: 0, pitch: 0 });
  return plan;
}

export function bow(duration: number, intensity: Intensity): MotionProgram {
  const { at, plan } = gesture(duration);
  const k = strength(intensity);
  // The hips withdraw as the torso hinges. The upper back follows, the
  // gaze settles last, then the spine unfolds from the base after the pause.
  at(0, 0.37, { type: "place_body", from: standing, offset: { right: 0, up: -0.17 * k, forward: -0.52 * k } });
  at(0.03, 0.4, { type: "pose_spine", segment: "base", pitch: 25 * k });
  at(0.07, 0.43, { type: "pose_spine", segment: "upper", pitch: 4 * k });
  at(0.09, 0.45, { type: "pose_head", pitch: 5 * k, neckShare: 0.55 });
  at(0, 0.28, { type: "hand_shape", side: "both", shape: "relaxed" });
  for (const side of ["left", "right"] as const) {
    at(0, 0.43, { type: "pose_arm", side, from: rest, ...rest, forward: 14 * k, flex: 6 });
    at(0.6, 0.98, { type: "pose_arm", side, ...rest });
  }
  at(0.58, 0.94, { type: "place_body", offset: standing });
  at(0.58, 0.93, { type: "pose_spine", segment: "base", pitch: 0 });
  at(0.61, 0.96, { type: "pose_spine", segment: "upper", pitch: 0 });
  at(0.63, 1, { type: "pose_head", pitch: 0, neckShare: 0.55 });
  return plan;
}

export function peace(duration: number, intensity: Intensity): MotionProgram {
  const { at, plan } = gesture(duration);
  const k = strength(intensity);
  liftHand(at, Math.max(0.16, 0.1 / duration), 0.56,
    { right: 0.41, up: -0.17 + 0.1 * k, forward: 0.31 });
  at(0, 0.48, { type: "place_body", from: standing, offset: { right: -0.35 * k, up: -0.16 * k, forward: 0.06 } },
    { type: "pose_arm", side: "left", from: rest, ...rest, forward: -10, flex: 24 * k });
  at(0.08, 0.53, { type: "pose_spine", segment: "lower", roll: 4 * k, yaw: -7 * k, pitch: 4 * k });
  at(0.22, 0.65, { type: "pose_head", roll: 7 * k, yaw: 7 * k, pitch: -3 * k });
  at(0.25, 0.57, { type: "pose_wrist", side: "right", twist: 32, tilt: -15, bend: -6 });
  at(0.31, 0.61, { type: "hand_shape", side: "right", shape: "peace" });
  at(0.65, 1, { type: "hold" });
  return plan;
}
