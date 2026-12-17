import { makeRig } from "./helpers/motion-rig.mjs";
import { Quaternion, Vector3 } from "three";
import { gunzipSync } from "node:zlib";
import fs from "node:fs";
import assert from "node:assert/strict";
import { cycles, winding } from "./helpers/choreography-metrics.mjs";
const dir = "test-results/stage5/",
  read = (n) => JSON.parse(fs.readFileSync(dir + n + ".json"));
const save = (n, x) => fs.writeFileSync(dir + n + ".json", JSON.stringify(x, null, 2));
const programs = read("programs"),
  metrics = read("metrics"),
  rig = makeRig(),
  report = {};
const Q = (q) => new Quaternion(...q).normalize(),
  V = (p) => new Vector3(...p);
const rel = (row, n, parent) => Q(row.q[parent]).invert().multiply(Q(row.q[n]));
const stat = (arr) => ({
  mean: arr.reduce((s, x) => s + x.value, 0) / arr.length,
  peak: arr.reduce((x, y) => (x.value > y.value ? x : y)),
});
for (const [id, m] of Object.entries(metrics)) {
  const p = programs[id];
  rig.load(p);
  const h = 0.001;
  const joins = m.boundary.map(({ t }) => {
    const [a, b, c] = [-h, 0, h].map((dt) => rig.sample(t + dt, false));
    const linear = [],
      angular = [];
    for (const n in a.q) {
      const l = V(b.p[n]).sub(V(a.p[n])).divideScalar(h),
        r = V(c.p[n]).sub(V(b.p[n])).divideScalar(h);
      linear.push({
        joint: n,
        value: l.distanceTo(r),
        in: l.length(),
        out: r.length(),
        displacement: V(c.p[n]).distanceTo(V(a.p[n])),
      });
      const ql = Q(a.q[n]).invert().multiply(Q(b.q[n])),
        qr = Q(b.q[n]).invert().multiply(Q(c.q[n]));
      angular.push({ joint: n, value: ql.angleTo(qr) / h });
    }
    return {
      t,
      frame: t * 30,
      linear: stat(linear),
      angular: stat(angular),
      maxSpeed: Math.max(...linear.map((x) => x.in)),
    };
  });
  const item = (report[id] = { joins });
  if (!/^(natural|before|live|mirror|gentle|energetic|elegant|playful|sharp)/.test(id)) continue;
  const rows = JSON.parse(gunzipSync(fs.readFileSync(dir + "solved/" + id + ".gz")));
  const [turn, step, raise, wave, lower] = m.targets;
  const mirror = id === "mirror",
    hand = mirror ? "右" : "左",
    foot = mirror ? "左" : "右";
  const active = rows.filter((r) => r.t >= wave.start && r.t <= wave.end);
  const min = (s, bone) => Math.min(...active.map((r) => r.p[s + bone][1] - r.p[s + "肩"][1]));
  const last = rows.at(-1);
  const ranges = [turn, step, raise, wave, lower].map((e, j) => {
    const times = rows.slice(1).flatMap((r, i) => {
      if (r.t <= e.start || r.t > e.end + 1e-8) return [];
      function rotation(x) {
        if (j === 0) return Q(x.q.全ての親);
        return j === 3 ? rel(x, hand + "手首", hand + "ひじ") : rel(x, hand + "腕", hand + "肩");
      }
      const moving =
        j === 1
          ? V(r.p[foot + "足首D"]).distanceTo(V(rows[i].p[foot + "足首D"])) * 120 > 0.01
          : (rotation(r).angleTo(rotation(rows[i])) * 120 * 180) / Math.PI > (j === 0 ? 1 : 0.5);
      return moving ? [r.t] : [];
    });
    return {
      action: e.type,
      first: times[0] - 1 / 120,
      last: times.at(-1),
      startLagMs: 1000 * (times[0] - 1 / 120 - e.start),
      endLagMs: 1000 * (times.at(-1) - e.end),
    };
  });
  const drift = Math.max(
    ...rows
      .filter((r) => r.t >= step.end)
      .flatMap((r) => ["左heel", "右heel", "左toe", "右toe"].map((n) => V(r.p[n]).distanceTo(V(last.p[n])))),
  );
  const support = m.events.filter((x) => x.kind === "release").map((x) => x.support);
  const checks = {
    heading: Math.abs(m.rotation.signed - (mirror ? -90 : 90)) < 1 && Math.abs(m.rotation.travel - 90) < 2,
    step:
      step.side === (mirror ? "left" : "right") &&
      Math.abs(step.footDelta[2] - 1.3) < 0.001 &&
      Math.abs(step.footDelta[0]) < 0.001,
    support:
      support.length === 3 &&
      Math.min(...support) > 0.5 &&
      m.events.filter((x) => x.foot === foot && x.kind === "land").length === 2,
    order: ranges.every((x, i) => Number.isFinite(x.first) && (!i || ranges[i - 1].last <= x.first + 1e-6)),
    lift:
      min(hand, "手首") > 0.3 &&
      min(hand, "中指３") > 1.5 &&
      active.every((r) => r.p[foot + "手首"][1] - r.p[foot + "肩"][1] < -2),
    waves:
      m.waves[0].side === (mirror ? "right" : "left") &&
      m.waves[0].cycles === 2 &&
      m.waves[0].extrema.length === 4 &&
      m.waves[0].returned,
    settle:
      m.speed < 0.2 &&
      drift < 1e-5 &&
      m.final.margin > 0.2 &&
      Object.values(m.finish).every((x) => x.wristHeight < -4),
    contacts:
      m.stats120.shoeTravel.max < 1e-5 && m.stats120.penetration.max < 0.001 && m.stats120.ik.max < 1e-5,
    continuity: m.unintendedStops === 0 && m.boundary.every((x) => x.max.dv < 0.05),
  };
  Object.assign(item, {
    checks,
    ranges,
    drift,
    support,
    minWrist: min(hand, "手首"),
    minFinger: min(hand, "中指３"),
  });
  console.log(
    id,
    Object.entries(checks)
      .filter(([, pass]) => !pass)
      .map(([k]) => k),
  );
  save("acceptance", report);
}
for (const id of ["natural6", "natural4"]) save(id, programs[id]);
// Stress the calibrated lengths and skin envelope without representing a second rig.
const altered = makeRig(undefined, ([x, y, z]) => [x * 1.06, y < 10 ? y * 0.93 : y - 0.7, z * 1.05]);
const stress = {};
for (const id of ["natural4", "natural6", "mirror", "flow", "dance"]) {
  const r = altered.run(programs[id], 120, false);
  const ik = Math.max(
    ...r.flatMap(({ p }) => ["右", "左"].map((s) => V(p[s + "足首D"]).distanceTo(V(p[s + "足ＩＫ"])))),
  );
  stress[id] = {
    height: altered.height,
    ik,
    rotation: winding(r),
    minSole: Math.min(...r.flatMap((a) => Object.values(a.sole))),
    waves: metrics[id].targets.filter((e) => e.type === "wave").map((e) => cycles(r, e.side, e.start, e.end)),
  };
}
save("proportions", stress);
for (const x of Object.values(report)) if (x.checks) assert.ok(Object.values(x.checks).every(Boolean));
