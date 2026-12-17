// Local QA entry point. Example: node --import tsx tests/fit-motion.mjs public/NoCommercial.vmd 2505 2607
// A stride of 3 reserves two out of every three native frames for evaluation.
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { makeRig, passage, readVmd } from "./helpers/motion-rig.mjs";
import { compare, controllerRates, motionRates, physical } from "./helpers/motion-metrics.mjs";
import { fitMotion, refineContacts, refineWrists } from "../src/engine/MotionFitting.ts";
import { VMDExporter } from "../src/engine/VMDExporter.ts";
import { planSchema } from "../server/src/plan-schema.ts";

const [file, ...ranges] = process.argv.slice(2);
if (!file || !ranges.length || ranges.length % 2 !== 0)
  throw Error("Supply a VMD and one or more inclusive start/end frame pairs.");
const motions = readVmd(file),
  rig = makeRig();
const stride = Number(process.env.OBSERVATION_STRIDE ?? 1);
if (!Number.isInteger(stride) || stride < 1) throw Error("Expected a positive integer observation stride.");
const solve = (plan) => rig.run(plan, 30, false);
const end = motions.reduce((max, m) => Math.max(max, m.frameNum), 0);
for (let j = 0; j < ranges.length; j += 2) {
  const first = Number(ranges[j]),
    last = Number(ranges[j + 1]);
  if (
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    first < 0 ||
    last > end ||
    last - first < 15 ||
    last - first > 150 ||
    (last - first) % stride
  )
    throw Error("Use 15 to 150 frame intervals within the VMD, divisible by the observation stride.");
  const source = passage(motions, first, last);
  const input = { ...source, keyframes: source.keyframes.filter((_, i) => i % stride === 0) };
  const observed = rig.run(input);
  const fit = (uniform) =>
    refineWrists(refineContacts(fitMotion(input, uniform), observed, solve), observed, solve);
  // Same contact and wrist refinement for both estimates. The omitted frames
  // are first scored after both independent programs have been compiled.
  const programs = { uniform: fit(true), adaptive: fit(false) };
  const reference = rig.run(source);
  const folder = join(
    "test-results/stage2",
    basename(file, ".vmd") + "-" + first + "-" + last + "-stride" + stride,
  );
  mkdirSync(folder, { recursive: true });
  const metrics = { first, last, stride, height: rig.height };
  for (const [name, program] of Object.entries(programs)) {
    const validated = planSchema.parse(program);
    const rows = rig.run(validated);
    const compiled = rig.load(validated);
    const held = compare(reference, rows, rig.height, first, (i) => stride === 1 || i % stride !== 0);
    metrics[name] = {
      held: { position: held.position, rotation: held.rotation, hands: held.hands, feet: held.feet },
      all: compare(reference, rows, rig.height, first),
      rates: motionRates(reference, rows, first),
      controllers: controllerRates(compiled, first),
      physical: physical(reference, rows, first),
    };
    writeFileSync(join(folder, name + ".json"), JSON.stringify(validated));
    writeFileSync(join(folder, name + ".vmd"), VMDExporter.export(compiled, rig.player));
    console.log(
      first,
      name,
      "mean / max",
      held.position.mean.toFixed(4),
      held.position.max.toFixed(4),
      "pose ms",
      metrics[name].all.poseMs?.mean.toFixed(2),
    );
  }
  writeFileSync(join(folder, "metrics.json"), JSON.stringify(metrics, null, 2));
}
