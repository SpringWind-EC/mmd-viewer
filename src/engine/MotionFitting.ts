import { Quaternion, Vector3, MathUtils } from "three";
import { Bones } from "./RigCalibration";
import { buildMotionTracks, type MotionData } from "./MotionTracks";
import { compileMotionPlan } from "./MotionCompiler";
import { type MotionPath, type PathPoint, turnTargets, travelTargets } from "./MotionPath";
import type { MotionProgram } from "./MotionProgram";

type Target = keyof typeof Bones;
type Curve = { target: Target; travel: boolean; values: Vector3[]; tolerance: number; budget: number };
const round = (v: number) => Number(v.toFixed(4));
const mean = (values: Vector3[]) =>
  values.reduce((sum, v) => sum.add(v), new Vector3()).divideScalar(values.length);

// Log coordinates let us estimate three parameters per rotation instead of
// fitting four dependent quaternion components. Choose the nearest winding.
function angles(q: Quaternion, previous?: Vector3) {
  const v = new Vector3(q.x, -q.y, q.z);
  const length = v.length();
  if (length < 1e-9)
    return previous && previous.length() > 180 ? previous.clone().setLength(360) : new Vector3();
  const angle = MathUtils.radToDeg(2 * Math.atan2(length, q.w));
  v.divideScalar(length);
  return v.multiplyScalar(angle + 360 * Math.round(((previous?.dot(v) ?? 0) - angle) / 360));
}

function sampleCurve(
  track: ReturnType<typeof buildMotionTracks>,
  target: Target,
  travel: boolean,
  count: number,
  branch?: Vector3[],
) {
  const values: Vector3[] = [];
  for (let i = 0; i < count; ++i) {
    const { position: p, rotation: q } = track.sample(Bones[target], (track.duration * i) / (count - 1));
    values.push(travel ? new Vector3(-p.x, p.y, p.z) : angles(q, branch?.[i] ?? values.at(-1)));
  }
  return values;
}

// Project residuals onto adjacent controls with triangular support. The
// diagonal normal-equation approximation is damped to avoid chasing noise.
function adjust(path: MotionPath, residual: Vector3[], gain: number, limit: number) {
  const sums = path.points.map(() => new Vector3());
  const weights = sums.map(() => 0);
  let j = 0;
  residual.forEach((r, i) => {
    const u = i / (residual.length - 1);
    while (path.points[j + 1][0] < u) j++;
    const fraction = (u - path.points[j][0]) / (path.points[j + 1][0] - path.points[j][0]);
    for (const k of [j, j + 1]) {
      const w = k === j ? 1 - fraction : fraction;
      weights[k] += w * w;
      sums[k].addScaledVector(r, w);
    }
  });
  path.points.forEach((p, k) => {
    const delta = sums[k].multiplyScalar(gain / Math.max(1, weights[k])).clampLength(0, limit);
    for (let i = 0; i < 3; i++) p[i + 1] = round(p[i + 1] + delta.getComponent(i));
  });
}

function fitCurve(curve: Curve, duration: number, uniform: boolean): MotionPath {
  const { target, travel, values, tolerance, budget } = curve;
  const n = values.length - 1;
  // Start from neighbourhood means, including one-sided windows at the edges.
  const control = (i: number): PathPoint => {
    const v = mean(values.slice(Math.max(i - 1, 0), i + 2));
    return [round(i / n), round(v.x), round(v.y), round(v.z)];
  };
  const path: MotionPath = {
    type: travel ? "travel_path" : "turn_path",
    target,
    points: [control(0), control(n)],
  };
  const constant = mean(values);
  if (values.every((v) => v.distanceTo(constant) < tolerance)) {
    path.points = [0, 1].map((t) => [t, round(constant.x), round(constant.y), round(constant.z)]);
    return path;
  }
  const errors = (regularize = false) => {
    const tracks = buildMotionTracks(compileMotionPlan({ duration, operators: [path] }));
    // A coarse spline can take the opposite winding from the observations.
    // Compare on the same branch so that it does not spend its entire
    // budget repairing a spurious 360-degree residual.
    const samples = sampleCurve(tracks, target, travel, n + 1, values);
    return values.map((v, i) => {
      const r = v.clone().sub(samples[i]);
      if (regularize && i > 0 && i < n) {
        // Penalize local curvature in the prediction. Keep a bounded weight
        // so that an observed reversal still dominates the regularizer.
        const curvature = samples[i - 1]
          .clone()
          .add(samples[i + 1])
          .addScaledVector(samples[i], -2);
        r.addScaledVector(curvature, travel ? 0.2 : 0.95);
      }
      return r;
    });
  };
  if (uniform) {
    path.points = Array.from({ length: Math.min(6, budget) }, (_, i) =>
      control(Math.round((n * i) / (Math.min(6, budget) - 1))),
    );
  } else {
    // Add a phase only where the actual compiled spline misses sustained
    // curvature. A minimum separation prevents frame-by-frame tracing.
    while (path.points.length < budget) {
      const r = errors();
      let peak = tolerance,
        at = -1;
      for (let i = 1; i < n; i++) {
        if (path.points.some((p) => Math.abs(p[0] * n - i) < 2.99)) continue;
        const score = mean(r.slice(i - 1, i + 2)).length();
        if (score > peak) {
          peak = score;
          at = i;
        }
      }
      if (at < 0) break;
      path.points.push(control(at));
      path.points.sort((a, b) => a[0] - b[0]);
    }
  }
  for (let i = 0; i < 5; i++) adjust(path, errors(!uniform), 0.57, travel ? 0.1 : 3);
  // Preserve a requested rest boundary. An unconstrained least-squares
  // correction can otherwise begin a positive turn slightly below zero.
  for (const i of [0, n]) {
    if (values[i].lengthSq() < 1e-16) path.points[i === 0 ? 0 : path.points.length - 1] = [i / n, 0, 0, 0];
  }
  return path;
}

export type FootSample = {
  sole: Record<string, number>;
  p: Record<string, number[]>;
  q: Record<string, number[]>;
};
export type Solve = (plan: MotionProgram) => FootSample[];

function clearanceGoals(samples: FootSample[], side: string) {
  let airborne = samples[0].sole[side] > 0.06;
  return samples.map(({ sole }, i) => {
    const y = sole[side],
      next = samples[i + 1]?.sole[side] ?? y;
    if (y > 0.08 && next > 0.08) airborne = true;
    if (y <= 0.06 && next <= 0.06) airborne = false;
    // Leave a small margin for a low swing without creating a new plant.
    return airborne ? Math.max(0.085, y) : Math.max(0.008, Math.min(0.04, y));
  });
}

function contactCost(rows: FootSample[], ref: FootSample[]) {
  let cost = 0;
  for (const side of ["右", "左"]) {
    const goals = clearanceGoals(ref, side);
    let last = 0,
      speed = 0;
    rows.forEach(({ p, sole }, i) => {
      const goal = goals[i];
      const error = sole[side] - goal;
      const distance = (a: number[], b: number[]) => Math.hypot(...a.map((v, k) => v - b[k]));
      const miss = distance(p[side + "足ＩＫ"], p[side + "足首D"]);
      const slide =
        i === 0 || goal > 0.05
          ? 0
          : Math.hypot(...[0, 2].map((k) => p[side + "足首D"][k] - rows[i - 1].p[side + "足首D"][k]));
      const change = error - last;
      cost +=
        (goal < 0.06 ? 5 : 0.4) * error ** 2 +
        8 * Math.min(0, sole[side]) ** 2 +
        3 * miss ** 2 +
        0.2 * slide ** 2 +
        0.04 * distance(p[side + "ひざD"], ref[i].p[side + "ひざD"]) ** 2 +
        (i > 1 ? 0.4 * (change - speed) ** 2 : 0);
      speed = change;
      last = error;
    });
  }
  return cost;
}

// Offline authoring tool. Neither the solver nor any reference data is
// required to play the returned Manual JSON program.
export function fitMotion(reference: MotionData, uniform = false): MotionProgram {
  const tracks = buildMotionTracks(reference);
  const duration = roundDuration(tracks.duration);
  const count = Math.round(duration * 30) + 1;
  const operators: MotionPath[] = [];
  function fit(target: Target, travel = false) {
    const values = sampleCurve(tracks, target, travel, count);
    if (target === "center" && travel) {
      // Bake common pelvis/chest displacement into center travel. Residual
      // differences between these attachment points are measured after IK.
      const hips = sampleCurve(tracks, "lowerBody", true, count);
      const spine = sampleCurve(tracks, "upperBody", true, count);
      values.forEach((v, i) => v.addScaledVector(hips[i], 0.5).addScaledVector(spine[i], 0.5));
    }
    if (values.every((v) => v.length() < (travel ? 0.001 : 0.1))) return;
    const detail = /Thumb|Index|Middle|Ring|Pinky/.test(target);
    const tolerance = travel ? 0.045 : detail ? 5 : 1.35;
    const budget = Math.min(24, Math.max(2, Math.ceil(duration * (travel ? 5 : detail ? 1.5 : 4))));
    operators.push(fitCurve({ target, travel, values, tolerance, budget }, duration, uniform));
  }
  fit("allParent", true);
  fit("allParent");
  fit("center", true);
  fit("center");
  fit("waist");
  fit("lowerBody");
  for (const target of travelTargets) if (target.endsWith("FootIk")) fit(target, true);
  for (const pattern of [
    /FootIk$/,
    /Leg$|Knee$|Ankle$|FootEx$/,
    /^upperBody/,
    /Shoulder|Arm|Elbow|Wrist|HandTwist/,
    /^(neck|head|.*Eye)/,
    /Thumb|Index|Middle|Ring|Pinky/,
  ]) {
    for (const t of turnTargets) if (pattern.test(t)) fit(t);
  }
  if (!operators.length) {
    operators.push({
      type: "travel_path",
      target: "center",
      points: [
        [0, 0, 0, 0],
        [1, 0, 0, 0],
      ],
    });
  }
  return { duration, holdFinalPose: true, operators };
}

function roundDuration(t: number) {
  if (t < 0.5 || t > 5) throw Error("Fit a 0.5 to 5 second passage at a time.");
  return Number(t.toFixed(10));
}

// Refine controller height from the skinned sole, not the unsolved IK goal.
// Protect the shape and tempo of a swing. Allow a small floor tolerance.
export function refineContacts(plan: MotionProgram, reference: FootSample[], solve: Solve) {
  const result = structuredClone(plan);
  const center = result.operators.find((op) => op.type === "travel_path" && op.target === "center");
  if (center?.type === "travel_path") {
    // Share some clearance with the pelvis, especially at full extension
    // where shortening the effective leg causes a large knee displacement.
    const tracks = buildMotionTracks(compileMotionPlan(result));
    const corrections = reference.map(({ sole }, i) => {
      const up = tracks.sample(Bones.center, (i * result.duration) / (reference.length - 1)).position.y;
      const depth = MathUtils.clamp(-Math.min(sole["右"], sole["左"]), 0, 0.3);
      return new Vector3(0, depth * (0.25 + 0.8 * MathUtils.smoothstep(up, -0.75, -0.36)), 0);
    });
    adjust(center, corrections, 0.68, 0.26);
  }
  let best = structuredClone(plan),
    minimum = Infinity;
  for (let pass = 0; pass <= 14; pass++) {
    const rows = solve(result);
    if (rows.length !== reference.length) throw Error("Mismatched contact timelines");
    const score = contactCost(rows, reference);
    if (score < minimum) {
      minimum = score;
      best = structuredClone(result);
    }
    if (pass === 14) break;
    if (pass >= 2 && center?.type === "travel_path") {
      const offsets = rows.map(({ p, sole }, i) => {
        let correction = 0;
        for (const s of ["右", "左"]) {
          const miss = p[s + "足ＩＫ"][1] - p[s + "足首D"][1];
          const delta = Math.max(0.006, reference[i].sole[s]) - sole[s];
          if (Math.abs(miss) > 0.012) correction += MathUtils.clamp(miss + delta, -0.05, 0.05);
        }
        return new Vector3(0, correction, 0);
      });
      adjust(center, offsets, 0.26, 0.025);
    }
    for (const [side, prefix] of [
      ["right", "右"],
      ["left", "左"],
    ]) {
      const path = result.operators.find(
        (op) => op.type === "travel_path" && op.target === side + "FootIk",
      );
      if (path?.type !== "travel_path") continue;
      const goals = clearanceGoals(reference, prefix);
      const residual = rows.map(({ sole, p }, i) => {
        const y = sole[prefix],
          goal = goals[i];
        const error = p[prefix + "足ＩＫ"][1] - p[prefix + "足首D"][1];
        const penalty = Math.sign(error) * Math.max(0, Math.abs(error) - 0.022);
        return new Vector3(0, MathUtils.clamp(goal - y - penalty - 0.55 * Math.min(0, y), -0.22, 0.32), 0);
      });
      if (pass >= 2 && pass <= 6 && path.points.length < 24) {
        let at = -1,
          peak = 0.025;
        const n = rows.length - 1;
        residual.forEach((r, i) => {
          if (
            reference[i].sole[prefix] > 0.08 ||
            Math.abs(r.y) <= peak ||
            path.points.some((p) => Math.abs(p[0] * n - i) < 1.99)
          )
            return;
          at = i;
          peak = Math.abs(r.y);
        });
        if (at >= 0) {
          const track = buildMotionTracks(
            compileMotionPlan({ duration: plan.duration, operators: [path] }),
          );
          const v = track.sample(Bones[path.target], (at * plan.duration) / n).position;
          path.points.push([round(at / n), round(-v.x), round(v.y), round(v.z)]);
          path.points.sort((a, b) => a[0] - b[0]);
        }
      }
      adjust(path, residual, pass < 6 ? 0.54 : 0.34, 0.13);
    }
  }
  const supported = balanceDoubleSupport(best, reference, solve);
  return preserveShortLifts(supported, reference, solve);
}

// With both legs near extension, a height change alone can lift one shoe
// and sink the other. Try a small constant pelvis tilt and depth offset for
// sustained double support. Keep the original rhythm and number of controls.
function balanceDoubleSupport(plan: MotionProgram, ref: FootSample[], solve: Solve) {
  if (!ref.every((row) => Math.max(row.sole["右"], row.sole["左"]) <= 0.06)) return plan;
  const initial = solve(plan);
  if (!initial.some((row) => Math.max(Math.abs(row.sole["右"]), Math.abs(row.sole["左"])) > 0.08))
    return plan;
  const score = (rows: FootSample[]) =>
    contactCost(rows, ref) +
    rows.reduce((sum, row, i) => {
      const drift = new Vector3()
        .fromArray(row.p["下半身"])
        .distanceToSquared(new Vector3().fromArray(ref[i].p["下半身"]));
      return sum + 0.25 * drift + 2 * Math.max(0, row.sole["右"], row.sole["左"]) ** 2;
    }, 0);
  let best = plan,
    minimum = score(initial);
  for (const [target, axis, step] of [
    ["lowerBody", 3, 2],
    ["center", 3, 0.05],
  ] as const) {
    const base = best;
    for (const multiplier of [-3, -2, -1, 1, 2, 3]) {
      const candidate = structuredClone(base);
      const path = candidate.operators.find(
        (op) => op.type === (target === "center" ? "travel_path" : "turn_path") && op.target === target,
      );
      if (!path || !("points" in path)) continue;
      for (const point of path.points) point[axis] = round(point[axis] + step * multiplier);
      const cost = score(solve(candidate));
      if (cost < minimum) {
        minimum = cost;
        best = candidate;
      }
    }
  }
  return best;
}

// A short toe-off can contribute very little to the integrated trajectory
// error. Check distinct low peaks after the global pass. Only adjust existing
// heights, and keep the change only when the solved local motion improves.
function preserveShortLifts(plan: MotionProgram, reference: FootSample[], solve: Solve) {
  const n = reference.length - 1;
  for (const [side, prefix] of [
    ["right", "右"],
    ["left", "左"],
  ]) {
    const path = plan.operators.find((op) => op.type === "travel_path" && op.target === side + "FootIk");
    if (path?.type !== "travel_path") continue;
    let rows: FootSample[] | undefined;
    for (let i = 2; i < n - 1; i++) {
      const peak = reference[i].sole[prefix];
      if (peak <= 0.08 || peak <= reference[i - 1].sole[prefix] || peak < reference[i + 1].sole[prefix])
        continue;
      let start = i,
        end = i;
      while (start > 0 && reference[start - 1].sole[prefix] > 0.06) start--;
      while (end < n && reference[end + 1].sole[prefix] > 0.06) end++;
      if (start === 0 || end === n || end - start < 1 || end - start > 4) continue;
      rows ??= solve(plan);
      const hasLift = (data: FootSample[]) =>
        data
          .slice(start, end + 1)
          .some(
            ({ sole }, j) =>
              sole[prefix] > 0.08 && j + start < end && data[j + start + 1].sole[prefix] > 0.08,
          );
      if (hasLift(rows)) continue;
      const point = path.points.reduce((a, b) => (Math.abs(a[0] * n - i) < Math.abs(b[0] * n - i) ? a : b));
      const original = point[2];
      const loss = (data: FootSample[]) => {
        let score = contactCost(data, reference);
        for (let k = start; k <= end; k++) {
          const dy = data[k].sole[prefix] - reference[k].sole[prefix];
          score += 20 * dy * dy;
        }
        return score + (hasLift(data) ? 0 : 0.05);
      };
      let cost = loss(rows),
        height = original;
      for (const delta of [0.025, 0.05, 0.075, 0.1]) {
        point[2] = round(original + delta);
        const trial = solve(plan);
        const next = loss(trial);
        if (next < cost) {
          height = point[2];
          cost = next;
          rows = trial;
        }
      }
      point[2] = height;
    }
  }
  return plan;
}

// A small twist error at each shoulder, arm and forearm accumulates in
// world space at the palm. Refit only the wrist, preserving the solved reach.
export function refineWrists(plan: MotionProgram, reference: FootSample[], solve: Solve) {
  const result = structuredClone(plan);
  const solved = solve(plan);
  const tracks = buildMotionTracks(compileMotionPlan(plan));
  for (const path of result.operators) {
    if (path.type !== "turn_path" || !path.target.endsWith("Wrist")) continue;
    const name = Bones[path.target];
    const values: Vector3[] = [];
    solved.forEach(({ q }, i) => {
      const error = new Quaternion()
        .fromArray(q[name])
        .invert()
        .multiply(new Quaternion().fromArray(reference[i].q[name]));
      const local = tracks.sample(name, (plan.duration * i) / (solved.length - 1)).rotation;
      values.push(angles(local.multiply(error), values.at(-1)));
    });
    const candidate = fitCurve(
      { travel: false, target: path.target, values, tolerance: 1.5, budget: path.points.length },
      plan.duration,
      false,
    );
    const cost = (operator: MotionPath) => {
      const track = buildMotionTracks(
        compileMotionPlan({ duration: plan.duration, operators: [operator] }),
      );
      return sampleCurve(track, path.target, false, values.length, values).reduce(
        (sum, v, i) => sum + v.distanceToSquared(values[i]),
        0,
      );
    };
    if (cost(candidate) < cost(path)) path.points = candidate.points;
  }
  return result;
}
