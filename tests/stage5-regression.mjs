import fs from "node:fs";
import { gunzipSync } from "node:zlib";
import { makeRig } from "./helpers/motion-rig.mjs";
import { compare } from "./helpers/motion-metrics.mjs";
import { planSchema } from "../server/src/plan-schema.ts";
const base = "test-results/stage3/",
  report = {},
  rig = makeRig();
for (const group of ["manual", "transfer", "cached", "reference", "ai"]) {
  for (const [id, p] of Object.entries(JSON.parse(fs.readFileSync(base + group + ".json")))) {
    const expected = JSON.parse(gunzipSync(fs.readFileSync(base + "after/" + id + ".gz"))).filter(
      (_, i) => i % 4 === 0,
    );
    const m = rig.load(p);
    const poses = expected.map((r) => rig.sample(r.t, false));
    const { position, rotation } = compare(expected, poses, rig.height);
    const changed = position.max > 1e-6 || rotation.max > 1e-5;
    const schema = planSchema.safeParse(p).success;
    report[id] = { position, rotation, duration: m.duration, changed, schema, frames: poses.length };
    if (changed || !schema) console.log(id, position.max, rotation.max, schema);
  }
}
for (const [id, p] of Object.entries(JSON.parse(fs.readFileSync("test-results/stage4/programs.json")))) {
  const expected = JSON.parse(gunzipSync(fs.readFileSync("test-results/stage4/solved/" + id + ".gz"))).filter(
    (_, i) => i % 4 === 0,
  );
  const m = rig.load(planSchema.parse(p));
  const poses = expected.map((r) => rig.sample(r.t, false));
  const { position, rotation } = compare(expected, poses, rig.height);
  report["stage4/" + id] = {
    position,
    rotation,
    duration: m.duration,
    changed: position.max > 1e-6 || rotation.max > 1e-5,
    schema: true,
    frames: poses.length,
  };
}
fs.writeFileSync("test-results/stage5/regression.json", JSON.stringify(report, null, 2));
console.log("regression count", Object.keys(report).length);

if (Object.values(report).some((r) => r.changed || !r.schema)) throw Error("Prior control changed");
