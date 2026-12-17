import type { MechanicsOptions, MotionOperator, MotionProgram } from "../engine/MotionProgram";
import type { Intensity } from "../engine/RigCalibration";

export const restArm = { outward: -25, shoulderRoll: -10, flex: 12, forward: -4 };

export function strength(intensity: Intensity) {
  return { mild: 0.75, medium: 1, strong: 1.2 }[intensity];
}

// Author each phrase in fractions of its duration. Store resolved seconds in
// the draft so playback and export never depend on the current library.
export function score(duration: number, mechanics: MechanicsOptions | false) {
  const plan: MotionProgram = {
    duration, poseSpace: "absolute", holdFinalPose: true, mechanics, operators: [],
  };
  const seconds = (fraction: number) => fraction === 1 ? duration : Number((fraction * duration).toFixed(8));
  function at(start: number, end: number, ...ops: MotionOperator[]) {
    const startTime = seconds(start);
    const endTime = seconds(end);
    // Each editable plan owns its paths, offsets and starting poses.
    for (const op of ops) plan.operators.push({ ...structuredClone(op), startTime, endTime });
  }
  return { at, plan };
}
