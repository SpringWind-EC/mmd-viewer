// Offline retrieval screen. Nothing from the reference enters the runtime.
import fs from "node:fs";
import { Quaternion, Vector3 } from "three";
import { gunzipSync } from "node:zlib";
import { makeRig, passage, readVmd } from "./helpers/motion-rig.mjs";
import { cycles } from "./helpers/choreography-metrics.mjs";
const dir = "test-results/stage5/",
  rig = makeRig();
const rows = rig.run(passage(readVmd("public/NoCommercial.vmd"), 0, 5761), 30, false);
const read = (id) =>
  JSON.parse(gunzipSync(fs.readFileSync(dir + "solved/" + id + ".gz"))).filter((_, i) => !(i % 4));
const names = ["下半身", "右手首", "左手首", "左足首D", "右足首D", "頭"];
function heading(r) {
  const v = new Vector3(0, 0, 1).applyQuaternion(new Quaternion(...r.q.下半身));
  return Math.atan2(v.x, v.z);
}
const up = new Vector3(0, 1, 0);
const rel = (a, b, q) => new Vector3(...a).sub(new Vector3(...b)).applyQuaternion(q);
function describe(r, i, d) {
  const root = r[i].p.下半身,
    rot = new Quaternion().setFromAxisAngle(up, -heading(r[i]));
  const points = [],
    contact = [];
  for (let k = 0; k <= d * 30; k += 3) {
    const a = r[i + k];
    for (const n of names) points.push(...rel(a.p[n], root, rot).toArray());
    for (const s of ["右", "左"]) contact.push(a.sole[s] <= 0.08);
  }
  const angle = ((heading(r[i]) - heading(r[i + Math.round(d * 7.5)])) * 180) / Math.PI;
  return { points, contact, angle: ((angle + 540) % 360) - 180 };
}
const result = {};
for (const d of [6, 4]) {
  const target = describe(read("before" + d), 0, d);
  function distance(a) {
    let err = 0,
      mismatch = 0;
    for (let j = 0; j < target.points.length; j++) err += (a.points[j] - target.points[j]) ** 2;
    for (let j = 0; j < target.contact.length; j++) mismatch += Number(a.contact[j] !== target.contact[j]);
    const rms = Math.sqrt((err * 3) / target.points.length),
      fraction = mismatch / target.contact.length;
    return { rms, fraction, pelvisTurn: a.angle, score: rms + fraction * rig.height * 0.1 };
  }
  const candidates = [];
  for (let i = 0; i < rows.length - d * 30; i++)
    candidates.push({ frame: i, ...distance(describe(rows, i, d)) });
  const best = candidates.sort((a, b) => a.score - b.score)[0];
  const match = rows.slice(best.frame, best.frame + d * 30 + 1).map((v, i) => ({ ...v, t: i / 30 }));
  const item = (result[d] = {
    windows: candidates.length,
    manualPelvisTurn: target.angle,
    library: distance(describe(read("natural" + d), 0, d)),
    nearest: best,
    nearestLeftWave: cycles(match, "left", 0.6 * d, 0.85 * d),
    withinFiveDegrees: candidates.filter((c) => Math.abs(c.pelvisTurn - target.angle) < 5).length,
  });
  console.log(d, item);
}
fs.writeFileSync(dir + "retrieval.json", JSON.stringify(result, null, 2));
