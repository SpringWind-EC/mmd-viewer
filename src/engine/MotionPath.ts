import { Bones } from "./RigCalibration.js";

// One independent path per controller. A phase is a fraction of the operator
// interval. Travel uses right/up/forward. Turns are local rotation vectors
// in degrees (pitch, yaw to character right, roll), not Euler compositions.
export const travelTargets = ["allParent", "center", "leftFootIk", "rightFootIk"] as const;
export const turnTargets = (Object.keys(Bones) as (keyof typeof Bones)[]).filter(
  (key) => !/(D|IkParent|ToeIk|HandTip|Toe)$/.test(key),
);
export type PathPoint = [number, number, number, number];
export type MotionPath = {
  type: "travel_path" | "turn_path";
  target: keyof typeof Bones;
  points: PathPoint[];
  startTime?: number;
  endTime?: number;
};

export function validPath(path: MotionPath) {
  const travel = path.type === "travel_path";
  const targets: readonly string[] = travel ? travelTargets : turnTargets;
  const points = path.points;
  return (
    targets.includes(path.target) &&
    Array.isArray(points) &&
    points.length >= 2 &&
    points.length <= 24 &&
    points[0]?.[0] === 0 &&
    points.at(-1)?.[0] === 1 &&
    points.every(
      (p, i) =>
        Array.isArray(p) &&
        p.length === 4 &&
        p.every(Number.isFinite) &&
        (i === 0 || p[0] - points[i - 1][0] >= 0.001 - 1e-10) &&
        Math.hypot(p[1], p[2], p[3]) <= (travel ? 40 : 720),
    )
  );
}
