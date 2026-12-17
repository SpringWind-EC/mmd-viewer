import { Quaternion, Vector3 } from "three";
import { balanceSamples } from "./balance.mjs";
const Q = (a) => new Quaternion(...a).normalize(),
  V = (a) => new Vector3(...a);
const relative = (r, n, p) => Q(r.q[p]).invert().multiply(Q(r.q[n]));
const heading = (r) => {
  const v = new Vector3(0, 0, 1).applyQuaternion(Q(r.q.全ての親));
  return (-Math.atan2(v.x, v.z) * 180) / Math.PI;
};
export function winding(rows) {
  let signed = 0,
    travel = 0;
  const angles = rows.map(heading);
  for (let i = 1; i < angles.length; i++) {
    const d = ((angles[i] - angles[i - 1] + 540) % 360) - 180;
    signed += d;
    travel += Math.abs(d);
  }
  return { signed, travel, heading: angles.at(-1) };
}
export function cycles(rows, side, start, end, threshold = 0.28) {
  const s = side === "left" ? "左" : "右";
  const a = rows.filter((r) => r.t >= start - 1e-7 && r.t <= end + 1e-7);
  // Remove the instantaneous neutral finger direction in the forearm,
  // then project the displacement on the chest lateral axis. This rejects
  // whole-arm lowering and torso turns even during the two overlaps.
  const values = a.map((r) => {
    const finger = V(r.p[s + "中指３"]).sub(V(r.p[s + "手首"]));
    const neutral = finger
      .clone()
      .applyQuaternion(Q(r.q[s + "手首"]).invert())
      .applyQuaternion(Q(r.q[s + "ひじ"]));
    return finger.sub(neutral).applyQuaternion(Q(r.q.上半身2).invert()).x;
  });
  const extrema = [];
  values.forEach((x, i) => {
    if (
      Math.abs(x) < threshold ||
      !(Math.abs(x) > Math.abs(values[i - 1]) && Math.abs(x) >= Math.abs(values[i + 1]))
    )
      return;
    const e = { t: a[i].t, x, frame: a[i].t * 30 };
    if (extrema.at(-1)?.x * x > 0) {
      if (Math.abs(extrema.at(-1).x) < Math.abs(x)) extrema.pop();
      else return;
    }
    extrema.push(e);
  });
  const returned = Math.abs(values.at(-1)) < 0.25 * Math.abs(extrema.at(-1)?.x ?? 0);
  return {
    side,
    extrema,
    cycles: Math.max(0, Math.floor((extrema.length - (returned ? 0 : 1)) / 2)),
    returned,
    range: Math.max(...values) - Math.min(...values),
  };
}
export function observe(rows, body, side = "right", sign = 1) {
  const s = side === "right" ? "右" : "左",
    other = s === "右" ? "左" : "右";
  const movement = (n, parent, a, b, limit = 0.5) => {
    const qs = rows.map((r) => (parent ? relative(r, s + n, s + parent) : Q(r.q[n])));
    const active = rows.flatMap(({ t }, i) =>
      i && t > a && t <= b && ((qs[i].angleTo(qs[i - 1]) * 180) / Math.PI) * 120 > limit ? [t] : [],
    );
    return [active[0] - 1 / 120, active.at(-1)];
  };
  const windows = [
    movement("全ての親", null, 0, 1.8, 1),
    movement("腕", "肩", 1.2, 2.2),
    movement("手首", "ひじ", 2, 3.5),
    movement("腕", "肩", 3.3, 4),
  ];
  const overlaps = windows.slice(1).map(([t], i) => windows[i][1] - t);
  const rotation = winding(rows),
    wave = cycles(rows, side, 2, 3.5);
  const height = (r, side, joint) => r.p[side + joint][1] - r.p[side + "肩"][1];
  const active = rows.filter((r) => r.t >= 2.2 && r.t <= 3.3);
  const wrist = Math.min(...active.map((r) => height(r, s, "手首")));
  const finger = Math.min(...active.map((r) => height(r, s, "中指３")));
  const free = Math.max(...rows.map((r) => height(r, other, "手首")));
  const last = rows.at(-1);
  const finish = {
    margin: balanceSamples([last], body)[0].margin,
    sole: last.sole,
    wrist: height(last, s, "手首"),
    free: height(last, other, "手首"),
  };
  return {
    rotation,
    wave,
    windows,
    overlaps,
    wrist,
    finger,
    free,
    finish,
    checks: {
      direction:
        Math.abs(rotation.signed - sign * 180) < 1 &&
        Math.abs(rotation.travel - 180) < 2 &&
        Math.abs(Math.abs(rotation.heading) - 180) < 1,
      hand: wrist > 0.3 && finger > 1.5 && free < -2,
      count: wave.cycles === 2 && wave.extrema.length === 4 && wave.returned,
      overlap: overlaps.every((x, i) => Math.abs(x - [0.6, 0.2, 0.2][i]) <= 0.067),
      stance:
        finish.margin > 0.2 &&
        Object.values(last.sole).every((h) => h >= -0.001 && h <= 0.06) &&
        Math.max(finish.wrist, finish.free) < -4,
    },
  };
}
