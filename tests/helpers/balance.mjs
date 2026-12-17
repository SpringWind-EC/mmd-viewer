import { Quaternion, Vector3 } from "three";
import { feet } from "../../src/engine/BodyCalibration.ts";

const vec = (a) => new Vector3(...a);
const planar = (v) => [v.x, v.z];
const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

// Static signed distance is descriptive. A moving body can have a negative
// margin during a valid step. No contact force is available in PMX.
function hull(points) {
  const half = (points) => {
    const stack = [];
    for (const p of points) {
      while (stack.length >= 2 && cross(stack.at(-2), stack.at(-1), p) <= 0) stack.pop();
      stack.push(p);
    }
    return stack.slice(0, -1);
  };
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return [...half(points), ...half(points.reverse())];
}
function margin(poly, p) {
  if (poly.length < 3) return null;
  return Math.min(
    ...poly.map((a, i) => {
      const b = poly[(i + 1) % poly.length];
      return cross(a, b, p) / Math.hypot(a[0] - b[0], a[1] - b[1]);
    }),
  );
}

export function balanceSamples(rows, body) {
  const samples = rows.map(({ p, q, sole, t }) => {
    const com = new Vector3(),
      points = [],
      contact = {},
      centers = {};
    const add = (a, b, mass, f = 0.5) => com.addScaledVector(vec(p[a]).lerp(vec(p[b]), f), mass);
    // Coarse adult mass fractions (sum 1). No clothing, hair or force plate.
    add("下半身", "首", 0.498, 0.35);
    add("首", "頭", 0.08, 1.25);
    for (const s of feet) {
      add(s + "足D", s + "ひざD", 0.1, 0.43);
      add(s + "ひざD", s + "足首D", 0.047, 0.43);
      add(s + "足首D", s + "toe", 0.014);
      add(s + "腕", s + "ひじ", 0.028, 0.44);
      add(s + "ひじ", s + "手首", 0.016, 0.43);
      add(s + "手首", s + "中指３", 0.006);
      const ankle = vec(p[s + "足首D"]),
        rotation = new Quaternion(...q[s + "足首D"]);
      const low = body.legs[s].envelope
        .map((v) => vec(v).applyQuaternion(rotation).add(ankle))
        .filter((v) => v.y < sole[s] + 0.075);
      centers[s] = ankle.clone().lerp(vec(p[s + "toe"]), 0.36);
      const heel = p[s + "heel"][1],
        toe = p[s + "toe"][1];
      contact[s] = sole[s] > 0.08 ? "air" : heel - toe > 0.12 ? "toe" : toe - heel > 0.12 ? "heel" : "flat";
      if (contact[s] !== "air") points.push(...low.map(planar));
    }
    const polygon = hull(points),
      span = centers.左.clone().sub(centers.右).setY(0);
    const left = Math.min(
      1,
      Math.max(0, com.clone().sub(centers.右).dot(span) / Math.max(0.001, span.lengthSq())),
    );
    return { t, com: com.toArray(), left, polygon, contact, margin: margin(polygon, planar(com)) };
  });
  for (const [i, r] of samples.entries()) {
    const a = samples[Math.max(0, i - 1)],
      b = samples[Math.min(samples.length - 1, i + 1)];
    const v = vec(b.com)
      .sub(vec(a.com))
      .divideScalar(b.t - a.t || 1);
    const lookAhead = 0.12;
    const next = samples[Math.min(samples.length - 1, i + Math.round(lookAhead / (samples[1]?.t || 1)))];
    r.forecastMargin = margin(next.polygon, planar(vec(r.com).addScaledVector(v, lookAhead)));
  }
  return samples;
}
