import { z } from "zod";
import type { Intent } from "./choreography.js";

export class PlanningError extends Error {}
const side = z.enum(["left", "right"]);
const hands = z.enum(["left", "right", "both"]);
const time = z.number().min(0).max(30);
const window = { start: time, end: time };
const direction = z.enum(["forward", "outward"]);
const amplitude = z.number().min(0.1).max(1).optional();

export const patterns = [
  z.strictObject({
    ...window,
    type: z.literal("walk"),
    side,
    steps: z.int().min(2).max(6),
    stride: z.number().min(-1).max(1),
  }),
  z.strictObject({ ...window, type: z.literal("crouch"), depth: z.number().min(0.1).max(4) }),
  z.strictObject({ ...window, type: z.literal("rise") }),
  z.strictObject({ ...window, type: z.literal("reach"), side: hands, direction, amplitude }),
  z.strictObject({ ...window, type: z.literal("point"), side: hands, direction }),
  z.strictObject({ ...window, type: z.literal("sweep"), side: hands, direction, amplitude }),
  z.strictObject({ ...window, type: z.literal("roll"), side, cycles: z.int().min(1).max(3), amplitude }),
  z.strictObject({ ...window, type: z.literal("spin"), side }),
  z.strictObject({ ...window, type: z.literal("transition") }),
] as const;

// The result travels with the operators. Changing these presets later cannot
// re-style a saved performance. Curvature is in normalized arm lengths.
const styles = {
  natural: { strength: 0.6, arc: 0.3, accent: 0, bounce: 0.14, sway: 0.3, clearance: 0.46 },
  graceful: { strength: 0.65, arc: 0.74, accent: -0.16, bounce: 0.05, sway: 0.46, clearance: 0.5 },
  elegant: { strength: 0.65, arc: 0.74, accent: -0.16, bounce: 0.05, sway: 0.46, clearance: 0.5 },
  gentle: { strength: 0.32, arc: 0.12, accent: -0.26, bounce: 0, sway: 0.12, clearance: 0.3 },
  energetic: { strength: 0.96, arc: 0.38, accent: 0.54, bounce: 0.48, sway: 0.62, clearance: 0.79 },
  playful: { strength: 0.78, arc: 0.9, accent: 0.26, bounce: 0.98, sway: 0.97, clearance: 0.63 },
};
export function performanceFor(intent: Intent) {
  const style = styles[intent.style];
  const strength = intent.intensity ?? style.strength;
  const sharp = intent.stop === "sharp";
  return {
    strength,
    arc: style.arc,
    mechanics: {
      phrasing: {
        version: 1 as const,
        accent: sharp ? -0.65 : style.accent,
        bounce: style.bounce,
        sway: style.sway,
      },
      clearance: style.clearance,
      coordination: 0.45 + 0.55 * strength,
      relaxation: intent.style === "elegant" || intent.style === "graceful" ? 0.78 : 0.65,
      anticipation: intent.preparation ?? 0.75,
      followThrough: sharp ? 0 : (intent.followThrough ?? 0.65),
      preciseStop: sharp,
      planted: intent.feet === "planted",
      stillTorso: intent.isolation === "torso",
    },
  };
}

type Event = Intent["events"][number];
export const sides = (s: "left" | "right" | "both") => (s === "both" ? (["left", "right"] as const) : [s]);
export const oppositeSide = (s: "left" | "right") => (s === "left" ? "right" : "left");
export const round = (n: number) => Number(n.toFixed(9));
export function channels(e: Event): string[] {
  switch (e.type) {
    case "arm":
    case "reach":
    case "point":
    case "sweep":
      return sides(e.side).map((s) => "arm" + s);
    case "wave":
      return sides(e.side).map((s) => "wave" + s);
    case "rise":
    case "height":
    case "crouch":
    case "shift":
      return ["center"];
    case "turn":
    case "step":
    case "walk":
    case "spin":
    case "pivot":
    case "foot":
      return ["stance"];
    case "lean":
    case "roll":
      return ["torso"];
    case "transition":
      return ["center", "armleft", "armright", "torso", "stance", "waveleft", "waveright"];
    case "hold":
      return ["hold"];
  }
}

// Uniform phase boundaries are computed from the original interval, never
// by adding rounded durations. Preserve the very first and last times.
export function beats(e: Event, count: number, min: number) {
  if (e.end - e.start < count * min - 1e-9)
    throw new PlanningError("Allow at least " + round(count * min) + " seconds for this " + e.type + ".");
  const at = (i: number) => round(e.start + ((e.end - e.start) * i) / count);
  return Array.from({ length: count }, (_, i) => ({ start: at(i), end: at(i + 1) }));
}

// A stride is the distance beyond the support foot. The two feet therefore
// alternate past each other instead of shuffling into a parallel stance.
export function expand(events: Event[]) {
  return events
    .flatMap((e): Event[] => {
      const { start, end } = e;
      switch (e.type) {
        case "spin":
          return [{ type: "turn", degrees: e.side === "right" ? 360 : -360, start, end }];
        case "walk": {
          if (Math.abs(e.stride) < 0.15)
            throw new PlanningError("Use a signed walking stride of at least 0.15 units.");
          return beats(e, e.steps, 0.36).map((w, i) => ({
            ...w,
            type: "walk",
            side: i % 2 ? oppositeSide(e.side) : e.side,
            steps: 1,
            stride: e.stride,
          }));
        }
        default:
          return [e];
      }
    })
    .sort((a, b) => a.start - b.start);
}

export function reachTarget(
  side: "left" | "right",
  direction: "forward" | "outward",
  amount = 0.65,
  point = false,
) {
  const sign = side === "right" ? 1 : -1;
  const distance = point ? 0.82 : 0.45 + amount * 0.36;
  return direction === "forward"
    ? { right: sign * (point ? 0.48 : 0.35), up: point ? 0.24 : 0.16, forward: distance }
    : { right: sign * (point ? 0.99 : 0.62 + 0.35 * amount), up: 0.16, forward: 0.25 };
}
