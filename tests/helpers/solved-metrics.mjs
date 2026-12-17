// Stage 3 geometry and dynamics diagnostics at 120 Hz.
import { Vector3, Quaternion, Line3 } from "three";
import { balanceSamples } from "./balance.mjs";
import { contactEvents, stats } from "./motion-metrics.mjs";
import { buildMotionTracks } from "../../src/engine/MotionTracks.ts";
const sides = ["右", "左"];
const V = (a) => new Vector3(...a),
  D = (a, b) => V(a).distanceTo(V(b)),
  Q = (a) => new Quaternion(...a).normalize();
const deg = (a, b) => (Q(a).angleTo(Q(b)) * 180) / Math.PI;
const xz = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const hz = 120;

export function solvedMetrics(motion, rows, body) {
  const track = buildMotionTracks(motion),
    ops = motion.mechanics?.ops ?? [],
    swings = track.swings;
  const b = balanceSamples(rows, body),
    groups = {},
    push = (k, value, i, name) => {
      (groups[k] ??= []).push({ value, i, name });
    };
  const events = [],
    flags = {},
    peaks = {};
  const flag = (kind, i) => {
    (flags[kind] ??= []).push(i / 4);
  };
  const rate = (a, axis) => a.map((v, i) => (i ? (v[axis] - a[i - 1][axis]) * hz : 0));
  const near = (p, a, c) =>
    new Line3(V(a), V(c)).closestPointToPoint(V(p), true, new Vector3()).distanceTo(V(p));
  const authored = new Set(ops.map((o) => o.type));
  const angles = {};
  for (const n of [
    "下半身",
    "上半身2",
    "右肩",
    "左肩",
    "頭",
    "右手首",
    "左手首",
    "右足首D",
    "左足首D",
    "右ひざD",
    "左ひざD",
    "右ひじ",
    "左ひじ",
  ]) {
    const vel = rows.slice(1).map((r, i) => V(r.p[n]).sub(V(rows[i].p[n])).multiplyScalar(hz));
    const speeds = vel.map((v) => v.length());
    peaks[n] = { speed: Math.max(...speeds), frame: (1 + speeds.indexOf(Math.max(...speeds))) / 4 };
    const av = rows.slice(1).map((r, i) => {
      const q = Q(r.q[n]).multiply(Q(rows[i].q[n]).invert());
      const axis = new Vector3(q.x, q.y, q.z);
      return axis.setLength(
        (2 * hz * Math.atan2(axis.length(), Math.abs(q.w)) * Math.sign(q.w) * 180) / Math.PI,
      );
    });
    angles[n] = rows.map((r) => {
      let v = new Vector3(0, 0, 1).applyQuaternion(Q(r.q[n]));
      return (Math.atan2(v.x, v.z) * 180) / Math.PI;
    });
    let prevA;
    for (let i = 0; i < vel.length; i++) {
      push("velocity", speeds[i], i + 1, n);
      push("angularVelocity", av[i].length(), i + 1, n);
      if (!i) continue;
      const a = vel[i]
        .clone()
        .sub(vel[i - 1])
        .multiplyScalar(hz);
      push("acceleration", a.length(), i, n);
      push("angularAcceleration", av[i].distanceTo(av[i - 1]) * hz, i, n);
      push("velocityChange", a.length() / hz, i, n);
      if (prevA) {
        push("jerk", a.distanceTo(prevA) * hz, i, n);
        push("accelerationChange", a.distanceTo(prevA), i, n);
      }
      prevA = a;
      if (
        i > 4 &&
        i < vel.length - 4 &&
        speeds[i] < 0.035 &&
        speeds[i - 4] > 1 &&
        speeds[i + 4] > 1 &&
        vel[i - 4].dot(vel[i + 4]) > 0
      )
        flag("nearStop " + n, i);
      if (speeds[i] > 0.6 && speeds[i - 1] > 0.6 && vel[i].angleTo(vel[i - 1]) > 2.3)
        flag("reversal " + n, i);
    }
  }
  const eventsOf = (s) => contactEvents(rows, s);
  for (const s of sides) {
    const eventsS = eventsOf(s);
    for (const e of eventsS) {
      const support = s === "右" ? b[e.i - 1].left : 1 - b[e.i - 1].left;
      const start = swings.find((x) => x.s === s && rows[e.i].t >= x.a && rows[e.i].t <= x.b);
      events.push({
        foot: s,
        kind: e.kind,
        frame: e.i / 4,
        seconds: e.i / hz,
        support,
        deltaMs: start ? 1000 * (e.i / hz - (e.kind === "release" ? start.a : start.b)) : null,
      });
    }
    let anchor = null;
    for (const [i, row] of rows.entries()) {
      const { p, q, sole, t } = row,
        leg = body.legs[s];
      const intended =
        !ops.some(
          (o) =>
            (o.contact === "slide" || o.pivot) &&
            s === (o.side === "left" ? "左" : "右") &&
            t >= o.startTime &&
            t <= o.endTime,
        ) && !swings.some((x) => x.s === s && t > x.a && (x.held || t < x.b));
      const ankle = s + "足首D",
        knee = s + "ひざD",
        hip = s + "足D";
      if (intended) {
        anchor ??= row;
        for (let probe of [s + "heel", s + "toe"])
          push("shoeTravel", xz(p[probe], anchor.p[probe]), i, probe);
        push("ankleTravel", xz(p[ankle], anchor.p[ankle]), i, s);
        push("plantRotation", deg(q[ankle], anchor.q[ankle]), i, s);
        push("plantLift", Math.max(0, sole[s] - leg.soleHeight), i, s);
      } else anchor = null;
      push("ik", D(p[ankle], p[s + "足ＩＫ"]), i, s);
      push("penetration", Math.max(0, -sole[s]), i, s);
      push("sole", sole[s], i, s);
      for (const probe of ["heel", "toe"]) push(probe, p[s + probe][1], i, s);
      const kneeAngle = deg(q[hip], q[knee]),
        elbowAngle = deg(q[s + "腕"], q[s + "ひじ"]);
      push("kneeAngle", kneeAngle, i, s);
      push("elbowAngle", elbowAngle, i, s);
      push("wristAngle", deg(q[s + "ひじ"], q[s + "手首"]), i, s);
      if (
        kneeAngle > (leg.max * 180) / Math.PI + 0.1 ||
        elbowAngle > 151 ||
        deg(q[s + "ひじ"], q[s + "手首"]) > 100 ||
        deg(q[s + "肩"], q.上半身2) > 55 ||
        deg(q.上半身, q.上半身2) > 65
      )
        flag("range screen " + s, i);
      for (let [a, c, len] of [
        [hip, knee, leg.thigh],
        [knee, ankle, leg.shin],
        [s + "腕", s + "ひじ", leg.upperArm],
        [s + "ひじ", s + "手首", leg.forearm],
      ])
        push("lengthError", Math.abs(D(p[a], p[c]) - len), i, a);
      const arm = leg.upperArm + leg.forearm;
      const hand = p[s + "手首"],
        elbow = p[s + "ひじ"];
      if (near(p.頭, elbow, hand) < 0.17 * arm || near(p[s + "中指３"], p.首, p.頭) < 0.18 * arm)
        flag("face risk " + s, i);
      const other = s === "左" ? "右" : "左";
      for (let j = 0; j <= 4; j++) {
        const point = V(elbow)
          .lerp(V(hand), j / 4)
          .toArray();
        if (near(point, p.下半身, p.上半身2) < 0.15 * arm) {
          flag("torso risk " + s, i);
          break;
        }
        if (near(point, p[other + "ひじ"], p[other + "手首"]) < 0.115 * arm) {
          flag("arm risk " + s, i);
          break;
        }
      }
    }
  }
  for (const [i, { p, q, t }] of rows.entries()) {
    if (b[i].margin != null) push("outside", Math.max(0, -b[i].margin), i, "COM");
    if (b[i].forecastMargin != null) push("forecastOutside", Math.max(0, -b[i].forecastMargin), i, "COM");
    push("verticalCorrection", Math.abs(track.pelvisCorrection(t)), i, "center");
    if (D(p.左ひざD, p.右ひざD) < 0.42 * body.hipWidth) flag("knee proximity", i);
    const gap = V(p.左足首D).sub(V(p.右足首D)).applyQuaternion(Q(q.全ての親).invert());
    if (gap.x < 0) flag("foot crossing", i);
    const f = V(p.左腕).sub(V(p.右腕)).applyQuaternion(Q(q.下半身).invert());
    push("shoulderPelvisYaw", (Math.abs(Math.atan2(f.z, f.x)) * 180) / Math.PI, i, "shoulder line");
  }

  const stats120 = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, stats(v, 0, hz)]));
  return {
    stats120,
    events,
    flags,
    peaks,
    minMargin: Math.min(...b.map((v) => v.margin ?? Infinity)),
    final: b.at(-1),
  };
}
