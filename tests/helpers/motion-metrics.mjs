import { Vector3, Quaternion } from "three";
import { buildMotionTracks } from "../../src/engine/MotionTracks.ts";
import { sides } from "./motion-rig.mjs";

const vec = (a) => new Vector3(...a);
const quat = (a) => new Quaternion(...a).normalize();
const diff = (a, b) => vec(a).sub(vec(b));
const distance = (a, b) => diff(a, b).length();
const degrees = (a, b) => (quat(a).angleTo(quat(b)) * 180) / Math.PI;
const scale = (a, f) => a.map((v) => v * f);
const derivative = (a, hz) => a.slice(1).map((p, i) => scale(diff(p, a[i]).toArray(), hz));
const speed = (a) => Math.hypot(...a);
const hands = sides.map((s) => s + "手首"),
  feet = sides.flatMap((s) => [s + "足首D", s + "heel", s + "toe"]);
const major = [
  "下半身",
  "上半身",
  "上半身1",
  "上半身2",
  "首",
  "頭",
  ...sides.flatMap((s) =>
    ["肩", "腕", "ひじ", "手首", "足D", "ひざD", "足首D", "足先EX"].map((n) => s + n),
  ),
];

export function stats(samples, first = 0, hz = 30) {
  if (!samples.length) return null;
  const worst = samples.reduce((a, b) => (a.value >= b.value ? a : b));
  const frame = first + (worst.i * 30) / hz;
  return {
    mean: samples.reduce((a, b) => a + b.value, 0) / samples.length,
    max: worst.value,
    frame,
    seconds: frame / 30,
    joint: worst.name,
    n: samples.length,
  };
}

export function compare(ref, rows, height, first = 0, include = () => true) {
  if (ref.length !== rows.length || ref.some((r, i) => Math.abs(r.t - rows[i].t) > 1e-7))
    throw Error("Comparison requires identical timestamps");
  const metric = (names, fn) =>
    stats(
      rows.flatMap((row, i) =>
        include(i) ? names.map((name) => ({ i, name, value: fn(row, ref[i], name) })) : [],
      ),
      first,
    );
  const position = (a, b, n) => distance(a.p[n], b.p[n]);
  const orientation = (a, b, n) => degrees(a.q[n], b.q[n]);
  const byJoint = Object.fromEntries(
    Object.keys(ref[0].p).map((n) => [
      n,
      {
        position: metric([n], position),
        degrees: ref[0].q[n] ? metric([n], orientation) : null,
      },
    ]),
  );
  const result = {
    position: metric(major, position),
    heightPercent: metric(major, (...args) => (100 * position(...args)) / height),
    rotation: metric(major, orientation),
    hands: metric(hands, position),
    feet: metric(feet, position),
    fingers: metric(
      Object.keys(ref[0].p).filter((n) => n.includes("指")),
      position,
    ),
    root: metric(["全ての親"], position),
    rootRotation: metric(["全ての親"], orientation),
    center: metric(["センター"], position),
    pelvis: metric(["下半身"], position),
    gaze: metric(
      ["頭"],
      (a, b, n) =>
        (new Vector3(0, 0, 1)
          .applyQuaternion(quat(a.q[n]))
          .angleTo(new Vector3(0, 0, 1).applyQuaternion(quat(b.q[n]))) *
          180) /
        Math.PI,
    ),
    byJoint,
  };
  // Invariant to constant travel bias. Use full-clip extrema, never retime poses.
  const events = [];
  for (const [n, axis, sign] of [
    ["下半身", 1, -1],
    ["下半身", 1, 1],
    ["下半身", 0, -1],
    ...hands.flatMap((n) => [
      [n, 1, 1],
      [n, 2, 1],
      [n, 0, -1],
    ]),
    ["右足首D", 1, 1],
    ["左足首D", 1, 1],
  ]) {
    const data = (a) => a.map((row) => sign * row.p[n][axis]);
    const peak = (a) => a.indexOf(Math.max(...a));
    const v = data(ref),
      i = peak(v);
    if (i < 2 || i > rows.length - 3 || Math.max(...v) - Math.min(...v) < 0.25) continue;
    const j = peak(data(rows));
    events.push({
      name: n + " " + "xyz"[axis] + (sign > 0 ? " max" : " min"),
      i,
      reference: first + i,
      candidate: first + j,
      value: (Math.abs(j - i) * 1000) / 30,
    });
  }
  result.poseMs = stats(events, first);
  result.events = events;
  return result;
}

export function contactEvents(rows, s) {
  // Hysteresis distinguishes a skim from a second step. Require two samples.
  const events = [];
  let plant = rows[0].sole[s] <= 0.06;
  for (let i = 1; i < rows.length - 1; i++) {
    const cross = (y) => (plant ? y > 0.08 : y <= 0.06);
    if (cross(rows[i].sole[s]) && cross(rows[i + 1].sole[s])) {
      plant = !plant;
      events.push({ i, kind: plant ? "land" : "release" });
    }
  }
  return events;
}

export function physical(ref, rows, first = 0) {
  const result = {};
  for (const s of sides) {
    const name = s + "足首D",
      knee = s + "ひざD",
      hip = s + "足D";
    const planted = (i) => ref[i].sole[s] <= 0.06;
    const metric = (fn, allow = () => true) =>
      stats(
        rows.flatMap((r, i) => (allow(i) ? [{ name, i, value: fn(r, i) }] : [])),
        first,
      );
    const anchor = [];
    const axis = rows.map(({ p }) => {
      const line = diff(p[name], p[hip]).normalize(),
        v = diff(p[knee], p[hip]);
      return v.addScaledVector(line, -v.dot(line));
    });
    const events = contactEvents(rows, s);
    const available = events.slice();
    const matches = contactEvents(ref, s).map(({ i, kind }) => {
      const found = available
        .filter((e) => e.kind === kind)
        .sort((a, b) => Math.abs(i - a.i) - Math.abs(i - b.i))[0];
      if (found) available.splice(available.indexOf(found), 1);
      return {
        name: s + kind,
        i,
        reference: first + i,
        candidate: found ? first + found.i : null,
        value: found ? (Math.abs(found.i - i) * 1000) / 30 : null,
      };
    });
    const ankleSpeed = rows.slice(1).map((r, i) => degrees(r.q[name], rows[i].q[name]) * 30);
    const planar = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
    result[s] = {
      penetration: metric((r) => Math.max(0, -r.sole[s])),
      lift: metric((r, i) => Math.max(0, r.sole[s] - Math.max(0, ref[i].sole[s])), planted),
      slide: metric(({ p }, i) => {
        if (!i || !planted(i - 1)) anchor.push(p[name]);
        return planar(p[name], anchor.at(-1));
      }, planted),
      slideSpeed: metric(
        ({ p }, i) => 30 * planar(p[name], rows[i - 1].p[name]),
        (i) => i > 0 && planted(i) && planted(i - 1),
      ),
      ik: metric((r) => distance(r.p[name], r.p[s + "足ＩＫ"])),
      ankleDegPerSec: metric(
        (_, i) => ankleSpeed[i - 1],
        (i) => i > 0,
      ),
      ankleSpeedChange: metric(
        (_, i) => Math.abs(ankleSpeed[i - 1] - ankleSpeed[i - 2]),
        (i) => i > 1,
      ),
      kneeFlips: axis.flatMap((v, i) =>
        i && v.length() > 0.12 && axis[i - 1].length() > 0.12 && v.dot(axis[i - 1]) < 0 ? [first + i] : [],
      ),
      limbLengthDelta: metric(({ p }) =>
        Math.max(
          ...[
            [hip, knee],
            [knee, name],
            [s + "腕", s + "ひじ"],
            [s + "ひじ", s + "手首"],
          ].map(([a, b]) => Math.abs(distance(p[a], p[b]) - distance(ref[0].p[a], ref[0].p[b]))),
        ),
      ),
      wristChestDistance: metric(({ p }) => distance(p[s + "手首"], p.上半身2)),
      contactMs: stats(
        matches.filter((e) => e.value !== null),
        first,
      ),
      events: matches,
      extra: available.map((e) => ({ ...e, frame: e.i + first })),
      misses: matches.filter((e) => e.value === null).length,
    };
  }
  return result;
}

export function motionRates(ref, rows, first = 0) {
  const groups = {
    speed: [],
    angular: [],
    acceleration: [],
    jerk: [],
    velocityError: [],
    accelerationError: [],
  };
  const stops = [];
  for (const name of major) {
    const vectors = (a) =>
      derivative(
        a.map((r) => r.p[name]),
        30,
      );
    const v = vectors(rows),
      rv = vectors(ref),
      a = derivative(v, 30),
      ra = derivative(rv, 30);
    const add = (key, values, offset) =>
      values.forEach((value, i) => groups[key].push({ name, i: i + offset, value }));
    add("speed", v.map(speed), 1);
    add(
      "angular",
      rows.slice(1).map((r, i) => 30 * degrees(r.q[name], rows[i].q[name])),
      1,
    );
    add("acceleration", a.map(speed), 1);
    add("jerk", derivative(a, 30).map(speed), 2);
    add(
      "velocityError",
      v.map((u, i) => distance(u, rv[i])),
      1,
    );
    add(
      "accelerationError",
      a.map((u, i) => distance(u, ra[i])),
      1,
    );
    v.forEach((u, i) => {
      if (speed(u) < 0.05 && speed(rv[i]) > 1) stops.push({ name, frame: first + i + 1 });
    });
  }
  return { ...Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, stats(v, first)])), stops };
}

export function controllerRates(motion, first = 0) {
  const track = buildMotionTracks(motion);
  const sample = (t) => track.sample("センター", t).position.toArray();
  const values = Array.from({ length: Math.round(track.duration * 120) + 1 }, (_, i) => sample(i / 120));
  const results = {};
  let data = values;
  for (const [j, key] of ["speed", "acceleration", "jerk"].entries()) {
    data = derivative(data, 120);
    results[key] = stats(
      data.map((v, i) => ({ i: i + Math.ceil((j + 1) / 2), name: "センター", value: speed(v) })),
      first,
      120,
    );
  }
  // Finite one-sided velocities across each actual authored boundary.
  const linear = [],
    angular = [],
    h = 1e-5;
  for (const frame of motion.keyframes) {
    const t = frame.time;
    if (t <= h || t >= track.duration - h) continue;
    for (const name of frame.channels?.positions ?? Object.keys(frame.positions ?? {})) {
      const f = (x) => track.sample(name, x).position;
      linear.push({
        i: t * 30,
        name,
        value:
          f(t + h)
            .add(f(t - h))
            .addScaledVector(f(t), -2)
            .length() / h,
      });
    }
    for (const name of frame.channels?.bones ?? Object.keys(frame.bones ?? {})) {
      const f = (x) => track.sample(name, x).rotation;
      const left = f(t - h)
          .invert()
          .multiply(f(t)),
        right = f(t)
          .invert()
          .multiply(f(t + h));
      const delta = left.invert().multiply(right);
      angular.push({
        i: t * 30,
        name,
        value:
          (2 * Math.atan2(Math.hypot(delta.x, delta.y, delta.z), Math.abs(delta.w)) * 180) / (Math.PI * h),
      });
    }
  }
  return { ...results, linearJoin: stats(linear, first), angularJoin: stats(angular, first) };
}
