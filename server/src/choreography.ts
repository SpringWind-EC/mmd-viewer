import { z } from "zod";
import { sequenceSegmentSchema } from "./plan-schema.js";

import {
  patterns,
  expand,
  channels,
  beats,
  sides,
  round,
  performanceFor,
  reachTarget,
  oppositeSide,
  PlanningError,
} from "./movement-library.js";
export { PlanningError };

const side = z.enum(["left", "right"]);
const hands = z.enum(["left", "right", "both"]);
const unit = z.number().min(0).max(1);
const time = z.number().min(0).max(30);
const window = { start: time, end: time };
const position = z.strictObject({
  right: z.number().min(-1.5).max(1.5),
  up: z.number().min(-5.2).max(1.5),
  forward: z.number().min(-2).max(2),
});
const hand = z.enum(["raised", "relaxed", "other"]);
export const contextSchema = z.strictObject({
  segments: z.int().min(1).max(64),
  heading: z.number().min(-46080).max(46080),
  hands: z.strictObject({ left: hand, right: hand }),
  feet: z.strictObject({ left: position, right: position }),
  center: position,
  lean: z.number().min(-2240).max(2240).optional(),
});
const event = z.discriminatedUnion("type", [
  z.strictObject({ ...window, type: z.literal("turn"), degrees: z.number().min(-360).max(360) }),
  z.strictObject({
    ...window,
    type: z.literal("arm"),
    side: hands,
    target: z.enum(["raised", "forward", "relaxed", "rest"]),
  }),
  z.strictObject({
    ...window,
    type: z.literal("wave"),
    side: hands,
    cycles: z.int().min(1).max(5),
    amplitude: unit.optional(),
  }),
  z.strictObject({
    ...window,
    type: z.literal("step"),
    side,
    forward: z.number().min(-2).max(2),
    right: z.number().min(-1.5).max(1.5),
    contact: z.enum(["step", "slide"]),
  }),
  z.strictObject({ ...window, type: z.literal("foot"), side, height: z.number().min(0).max(1.5) }),
  z.strictObject({
    ...window,
    type: z.literal("pivot"),
    side,
    anchor: z.enum(["toe", "heel"]),
    degrees: z.number().min(-35).max(35),
  }),
  z.strictObject({ ...window, type: z.literal("shift"), right: z.number().min(-1).max(1) }),
  z.strictObject({ ...window, type: z.literal("height"), up: z.number().min(-4).max(0) }),
  z.strictObject({ ...window, type: z.literal("lean"), degrees: z.number().min(-20).max(30) }),
  z.strictObject({ ...window, type: z.literal("hold") }),
  ...patterns,
]);
export const intentSchema = z.strictObject({
  duration: z.number().min(0.5).max(30),
  initial: z.enum(["new", "continue"]),
  frame: z.literal("character"),
  style: z.enum(["natural", "graceful", "gentle", "energetic", "elegant", "playful"]),
  intensity: unit.optional(),
  preparation: unit.optional(),
  followThrough: unit.optional(),
  stop: z.enum(["sharp", "soft"]),
  isolation: z.enum(["none", "wrist", "torso"]),
  feet: z.enum(["free", "planted"]),
  finish: z.enum(["hold", "relaxed"]),
  events: z.array(event).min(1).max(40),
});
export const responseSchema = z.strictObject({
  result: z.union([
    intentSchema,
    z.strictObject({
      unsupported: z.enum(["target", "frame", "conflict", "duration", "context", "action", "range"]),
    }),
  ]),
});
export type Intent = z.infer<typeof intentSchema>;
type Event = Intent["events"][number];
type Context = z.infer<typeof contextSchema>;
type Segment = z.infer<typeof sequenceSegmentSchema>;
type Op = Segment["operators"][number];

function fail(message: string): never {
  throw new PlanningError(message);
}
const reasons = {
  target: "Use a hand beside the head, a forward reach or a lowered arm. Object contacts are unavailable.",
  frame:
    "Use the character’s own left, right or forward. Screen and world targets need a camera or scene reference.",
  conflict: "Release incompatible constraints or put the conflicting actions in separate time windows.",
  duration: "Use up to 30 seconds and split long actions at a pause within five seconds.",
  context: "Open a held operator plan first or describe the starting pose in a new request.",
  action: "That gesture needs finer controls. Use Manual JSON for unsupported actions.",
  range: "Reduce the distance, rotation or repetition count to fit the supported range.",
};

// Bound the expansion before invoking any rig code. Never cut an active action,
// including a wave whose last cycle overlaps the next arm target.
function partitions(duration: number, events: Event[]) {
  const ends: number[] = [];
  let a = 0;
  while (duration - a > 5 + 1e-9) {
    const limit = round(a + 5);
    const b = Math.max(
      ...[limit, ...events.flatMap((e) => [e.start, e.end])].filter(
        (t) =>
          t >= a + 0.25 &&
          t <= limit &&
          t <= duration - 0.25 &&
          !events.some((e) => e.start < t && t < e.end),
      ),
    );
    if (!Number.isFinite(b))
      fail("No safe cut within five seconds. Add a pause or shorten the overlapping group.");
    // Reserve preparation time for a step that starts right at the limit.
    // A quiet gap can be cut in the middle without retiming either action.
    const previous = Math.max(a, ...events.filter((e) => e.end <= b).map((e) => e.end));
    const cut = previous >= a + 0.25 && events.some((e) => e.start === b) ? round((previous + b) / 2) : b;
    ends.push(cut);
    a = cut;
  }
  return [...ends, duration];
}

export function resolveIntent(intent: Intent, prior?: Context) {
  const continuing = intent.initial === "continue";
  if (continuing && !prior) fail(reasons.context);
  const zero = () => ({ right: 0, up: 0, forward: 0 });
  const state =
    continuing && prior
      ? structuredClone(prior)
      : {
          segments: 0,
          heading: 0,
          hands: { left: "relaxed", right: "relaxed" },
          feet: { left: zero(), right: zero() },
          center: zero(),
        };
  const original = intent.events;
  const wristOnly = intent.isolation === "wrist";
  for (const [i, e] of original.entries()) {
    const span = e.end - e.start;
    if (span < 0.1 - 1e-9 || e.end > intent.duration || span > 5 || (i && original[i - 1].start > e.start))
      fail("List actions by start time. Each needs 0.1–5 seconds inside the requested duration.");
    if (wristOnly && e.type !== "wave" && e.type !== "hold")
      fail("Wrist isolation permits only waves and holds.");
    if (intent.isolation === "torso" && (channels(e).includes("torso") || channels(e).includes("center")))
      fail("Release torso isolation before leaning, rolling, shifting or changing height.");
    if (intent.feet === "planted" && e.type !== "transition" && channels(e).includes("stance"))
      fail("Release the planted feet before stepping, lifting, pivoting or turning.");
    if (e.type === "wave" && (span < 0.36 * e.cycles - 1e-9 || (e.amplitude ?? 1) <= 0))
      fail("Give each full wave at least 0.36 seconds and positive amplitude.");
    if (e.type === "wave" && !wristOnly) {
      for (const s of sides(e.side)) {
        const arm = original.slice(0, i).findLast((o) => channels(o).includes("arm" + s));
        if (arm && arm.end > e.start + span * 0.25)
          fail("Complete the lift by the first quarter of the wave.");
        const release = original.slice(i + 1).find((o) => channels(o).includes("arm" + s));
        if (release && (release.start < e.end - span * 0.3 || release.end < e.end))
          fail("Keep the hand raised through most of the last wave before lowering.");
      }
    }
    if (
      (e.type === "turn" && (!e.degrees || span < Math.abs(e.degrees) / 180)) ||
      (e.type === "spin" && span < 2)
    )
      fail("Specify a nonzero turn and allow at least one second per 180 degrees.");
    for (const other of original.slice(0, i)) {
      if (other.end <= e.start) continue;
      if (e.type === "hold" || other.type === "hold" || channels(e).some((c) => channels(other).includes(c)))
        fail(
          "Overlapping " +
            other.type +
            " and " +
            e.type +
            " compete for the same controls. Separate their windows.",
        );
    }
  }
  const events = expand(original);
  const ends = partitions(intent.duration, events);
  if (ends.length + state.segments > 64) fail("This would exceed 64 segments. Start a new plan.");
  const { strength, arc, mechanics } = performanceFor(intent);
  if (mechanics.preciseStop && intent.followThrough)
    fail("A sharp stop conflicts with follow-through. Set follow-through to zero.");
  let a = 0;
  const segments: Segment[] = [];
  for (const b of ends) {
    const operators: Op[] = [];
    let yaw = 0;
    const add = (op: Op) => operators.push(op);
    const handShape = (
      s: "left" | "right",
      point: boolean,
      times: { startTime: number; endTime: number },
    ) => {
      for (const finger of ["middle", "ring", "pinky", "index", "thumb"] as const)
        add({
          type: "finger",
          side: s,
          finger,
          curl: point ? (finger === "index" ? 0 : finger === "thumb" ? 0.35 : 0.82) : 0,
          ...times,
        });
    };
    const timing = (w: { start: number; end: number }) => ({
      startTime: round(w.start - a),
      endTime: round(w.end - a),
    });
    for (const e of events.filter((e) => e.start >= a && e.end <= b)) {
      const times = timing(e);
      switch (e.type) {
        case "turn":
          if (Object.values(state.feet).some((p) => p.up)) fail("Land the lifted foot before turning.");
          yaw += e.degrees;
          add({ type: "turn_body", yaw, ...times });
          break;
        case "transition":
          if (Object.values(state.feet).some((p) => p.up)) fail("Land both feet before settling.");
          add({ type: "place_body", from: state.center, offset: zero(), ...times });
          add({ type: "pose_torso", pitch: 0, roll: 0, yaw: 0, ...times });
          state.center = zero();
          for (const s of sides("both")) {
            add({ type: "pose_arm", side: s, outward: -25, shoulderRoll: -1, flex: 9, ...times });
            handShape(s, false, times);
            state.hands[s] = "relaxed";
          }
          break;
        case "roll": {
          const size = (e.amplitude ?? 0.65) * 16;
          const windows = beats(e, e.cycles * 4 + 1, 0.12);
          windows.forEach((w, i) => {
            const theta = ((i * Math.PI) / 2) * (e.side === "right" ? 1 : -1);
            const radius = i === windows.length - 1 ? 0 : size;
            add({
              type: "pose_torso",
              pitch: round(radius * Math.cos(theta)),
              roll: round(radius * Math.sin(theta)),
              ...timing(w),
            });
          });
          break;
        }
        case "reach":
        case "point":
        case "sweep":
          for (const s of sides(e.side)) {
            const windows = beats(e, e.type === "sweep" ? 2 : 1, 0.22);
            windows.forEach((w, i) => {
              const dir =
                i === windows.length - 1 ? e.direction : e.direction === "forward" ? "outward" : "forward";
              add({
                type: "reach",
                effector: s === "right" ? "right_hand" : "left_hand",
                anchor: "chest",
                offset: reachTarget(s, dir, e.type === "point" ? undefined : e.amplitude, e.type === "point"),
                arc: e.type === "sweep" ? Math.max(0.5, arc) : arc,
                ...timing(w),
              });
            });
            if (e.type === "point" || state.hands[s] === "other") handShape(s, e.type === "point", times);
            state.hands[s] = "other";
          }
          break;
        case "arm":
          for (const s of sides(e.side)) {
            if (state.hands[s] === "other") handShape(s, false, times);
            const sign = s === "right" ? 1 : -1;
            if (e.target === "raised" || e.target === "forward") {
              const high = e.target === "raised";
              add({
                type: "reach",
                effector: s === "right" ? "right_hand" : "left_hand",
                anchor: high ? "head" : "chest",
                offset: high
                  ? { right: sign * 0.57, up: -0.13, forward: 0.29 }
                  : { right: sign * 0.35, up: 0.16, forward: 0.62 },
                arc,
                ...times,
              });
            } else {
              const relaxed = e.target === "relaxed";
              add({
                type: "pose_arm",
                side: s,
                outward: relaxed ? -25 : 0,
                shoulderRoll: relaxed ? -1 : 0,
                flex: relaxed ? 9 : 0,
                ...times,
              });
            }
            state.hands[s] = e.target === "raised" ? "raised" : e.target === "forward" ? "other" : "relaxed";
          }
          break;
        case "wave":
          for (const s of sides(e.side)) {
            if (!wristOnly && state.hands[s] !== "raised")
              fail("Raise the " + s + " hand before waving or request wrist-only movement.");
            if (wristOnly) {
              const n = 2 * e.cycles,
                amp = 34 * (e.amplitude ?? 0.38 + 0.4 * strength);
              let t = times.startTime;
              for (let k = 0; k <= n; k++) {
                const end =
                  k === n ? times.endTime : round(times.startTime + ((k + 0.5) * (e.end - e.start)) / n);
                add({
                  type: "pose_wrist",
                  side: s,
                  tilt: k === n ? 0 : amp * (k % 2 ? -1 : 1),
                  startTime: t,
                  endTime: end,
                });
                t = end;
              }
            } else
              add({
                type: "oscillate",
                effector: s === "right" ? "right_hand" : "left_hand",
                axis: "horizontal",
                cycles: e.cycles,
                amplitude: e.amplitude ?? 0.38 + 0.4 * strength,
                ...times,
              });
          }
          break;
        case "walk":
        case "step":
        case "foot": {
          const from = state.feet[e.side];
          const opposite = state.feet[oppositeSide(e.side)];
          const offset =
            e.type === "foot"
              ? { ...from, up: e.height }
              : e.type === "walk"
                ? { up: 0, right: from.right, forward: round(opposite.forward + e.stride) }
                : { up: 0, right: round(from.right + e.right), forward: round(from.forward + e.forward) };
          if (e.type === "walk" && (offset.forward - from.forward) * e.stride <= 0)
            fail("Start walking with the trailing foot or increase stride.");
          if (opposite.up > 0 || (e.type !== "foot" && from.up))
            fail("Keep a support foot down and land before stepping.");
          if (
            Math.abs(offset.forward) > 2 ||
            Math.abs(offset.right) > 1.5 ||
            (e.side === "right" ? -1 : 1) * (offset.right - opposite.right) > 0.85
          )
            fail("This placement exceeds the grounded stance. Reduce travel or avoid crossing the feet.");
          if (offset.up === from.up && offset.forward === from.forward && offset.right === from.right)
            fail("Specify a change of foot placement.");
          add({
            type: "place_foot",
            side: e.side,
            contact: e.type === "step" ? e.contact : "step",
            from,
            offset,
            ...times,
          });
          state.feet[e.side] = offset;
          break;
        }
        case "pivot":
          add({ type: "pose_ankle", side: e.side, pivot: e.anchor, yaw: e.degrees, ...times });
          break;
        case "rise":
        case "crouch":
        case "shift":
        case "height": {
          const from = state.center;
          if (e.type === "rise" && from.up >= 0)
            fail("A rise needs a crouched starting pose. Set a crouch or height first.");
          if (e.type === "crouch" && -e.depth >= from.up)
            fail("Choose a deeper crouch or use height to move up.");
          const offset =
            e.type === "shift"
              ? { ...from, right: e.right }
              : { ...from, up: e.type === "height" ? e.up : e.type === "rise" ? 0 : -e.depth };
          add({ type: "place_body", from, offset, ...times });
          state.center = offset;
          break;
        }
        case "lean":
          add({ type: "pose_torso", pitch: e.degrees, ...times });
          break;
        case "hold":
          add({ type: "hold", ...times });
          break;
      }
    }
    if (operators.length > 100) fail("More than 100 operators in a segment. Reduce repetitions.");
    if (!operators.length) add({ type: "hold" });
    const segment = sequenceSegmentSchema.safeParse({
      duration: round(b - a),
      poseSpace: "absolute",
      holdFinalPose: true,
      continuePrevious: continuing || segments.length > 0,
      loop: false,
      mechanics: wristOnly
        ? false
        : { ...mechanics, phrasing: { ...mechanics.phrasing, linked: segments.length > 0 } },
      operators,
    });
    if (!segment.success) fail("Cannot compile this segment. " + segment.error.issues[0].message);
    segments.push(segment.data);
    a = b;
  }
  const lean = events.findLast((e) => channels(e).includes("torso"));
  const pitch = lean ? (lean.type === "lean" ? lean.degrees : 0) : continuing ? prior?.lean : 0;
  if (
    intent.finish === "relaxed" &&
    (pitch ||
      Object.values(state.hands).some((h) => h !== "relaxed") ||
      Object.values(state.feet).some((p) => p.up) ||
      state.center.up ||
      state.center.right)
  )
    fail("A relaxed finish needs explicit lowering, recentering and foot landing windows.");
  return segments.length === 1 ? segments[0] : { segments };
}

export function decodeChoreography(output: unknown, prior?: Context) {
  const parsed = responseSchema.safeParse(output);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    fail(
      "Invalid motion plan. Check action types, targets, times and counts (1–5 full cycles). " +
        issue.path.join("."),
    );
  }
  const intent = parsed.data.result;
  if ("unsupported" in intent) fail(reasons[intent.unsupported]);
  return { intent, plan: resolveIntent(intent, prior) };
}
