// Render the original one-action presets and current programs at matched times.
import { mkdirSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { starters } from "../src/starters.ts";
import { makeRig } from "./helpers/motion-rig.mjs";
import { capture } from "./helpers/capture-comparison.mjs";

const dir = "test-results/library-refresh/";
mkdirSync(dir + "solved", { recursive: true });
const rig = makeRig();
const comparisons = {};
const angles = {
  wave_right: -.2, run_forward: 1.15, left_jab: .94, bow: 1, dance_sway: -.18,
  fighting_stance: -.46, crouch: -.95, photo_peace_sign: -.08, right_uppercut: -.85,
};
const selected = process.argv.slice(2);
for (const { type, name, plan } of starters) {
  if (selected.length && !selected.includes(type)) continue;
  const ids = ["old-" + type, type];
  const original = { duration: plan.duration, actions: [{ type }] };
  for (const [i, program] of [original, plan].entries()) {
    const id = ids[i];
    const prefix = dir + "solved/" + id;
    writeFileSync(dir + id + ".json", JSON.stringify(program, null, 2));
    writeFileSync(prefix + ".compiled.json", JSON.stringify(rig.load(program)));
    writeFileSync(prefix + ".gz", gzipSync(JSON.stringify(rig.run(program, 120, false))));
  }
  // The mannequin has fixed palms. Review the finger sign on the actual rig.
  const view = type === "photo_peace_sign" ? [angles[type], 15.5, 24, true, .03, -1] :
    [angles[type], type === "wave_right" ? 11 : 10, type === "wave_right" ? 45 : 42,
      false, .07, 0, type === "run_forward" ? -2 : 0];
  comparisons[type] = [ids, ["Original · " + name, "New · " + name], view];
}
await capture(dir, comparisons);
