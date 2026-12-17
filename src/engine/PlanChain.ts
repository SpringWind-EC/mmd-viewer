import type { MotionProgram, MotionSequence } from "./MotionProgram";
import type { PlanData } from "../services/api";

export function segmentsOf(plan: PlanData | null): MotionProgram[] {
  if (!plan || "actions" in plan) return [];
  return "segments" in plan ? plan.segments : [plan];
}

// A sequence with a continuing first operator program is a transport fragment.
// Only the complete chain can be stored or passed to compileMotionSequence.
export function completePlan(previous: PlanData | null, fragment: PlanData): PlanData {
  if ("actions" in fragment) return fragment;
  const incoming = segmentsOf(fragment);
  const prefix = incoming[0]?.continuePrevious ? segmentsOf(previous) : [];
  if (incoming[0]?.continuePrevious && !prefix.length)
    throw Error("Start or open a held operator plan before continuing.");
  const segments = [...prefix, ...incoming];
  if (!segments.length || segments.length > 64)
    throw Error("Start a new plan. A sequence supports 1–64 segments.");
  if (
    segments.some(
      (p, i) =>
        !p ||
        Boolean(p.continuePrevious) !== i > 0 ||
        !Array.isArray(p.operators) ||
        !p.operators.length ||
        p.operators.length > 100,
    )
  )
    throw Error("Use 1–100 operators per segment and continue only after the first segment.");
  return segments.length === 1 ? segments[0] : ({ segments } satisfies MotionSequence);
}

type Hand = "raised" | "relaxed" | "other";
const zero = () => ({ right: 0, up: 0, forward: 0 });

// Supply a bounded summary only. Motion and raw prompts stay with the draft.
export function planContext(plan: PlanData | null) {
  const segments = segmentsOf(plan);
  if (
    !segments.length ||
    segments.some(
      (p) =>
        p.loop ||
        p.holdFinalPose === false ||
        p.operators.some((o) => o.type === "turn_path" || o.type === "travel_path"),
    )
  )
    return;
  const hands: Record<"left" | "right", Hand> = { left: "relaxed", right: "relaxed" };
  const feet = { left: zero(), right: zero() };
  let center = zero(),
    lean = 0,
    heading = 0;
  for (const p of segments) {
    const origin = structuredClone({ center, feet });
    let yaw = 0;
    const entryLean = lean;
    for (const o of [...p.operators].sort((a, b) => (a.startTime ?? 0) - (b.startTime ?? 0))) {
      if (o.type === "turn_body") yaw = o.yaw;
      if (o.type === "pose_torso") lean = (p.poseSpace ? 0 : entryLean) + (o.pitch ?? 0);
      if (o.type === "place_body" || o.type === "place_foot") {
        const base = p.poseSpace ? zero() : o.type === "place_body" ? origin.center : origin.feet[o.side];
        const pos = { ...o.offset };
        for (const k of ["up", "right", "forward"] as const) pos[k] += base[k];
        if (o.type === "place_body") center = pos;
        else feet[o.side] = pos;
      }
      if (o.type === "pose_arm") hands[o.side] = (o.outward ?? 0) <= 0 && !o.forward ? "relaxed" : "other";
      if (o.type === "reach" || o.type === "move_effector") {
        const side = o.effector === "right_hand" ? "right" : o.effector === "left_hand" ? "left" : null;
        if (side)
          hands[side] = (o.type === "reach" ? o.anchor === "head" : o.region === side + "_side_of_head")
            ? "raised"
            : "other";
      }
    }
    heading += yaw;
  }
  // Unsupported legacy ranges should not block a new independent request.
  if (
    [center, ...Object.values(feet)].some(
      (p) => Math.abs(p.right) > 1.5 || Math.abs(p.forward) > 2 || p.up > 1.5 || p.up < -5.2,
    )
  )
    return;
  return { segments: segments.length, heading, hands, feet, center, ...(lean ? { lean } : {}) };
}
