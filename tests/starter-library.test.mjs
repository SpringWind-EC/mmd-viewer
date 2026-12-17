import assert from "node:assert/strict";
import { test } from "node:test";
import { Parser } from "three/examples/jsm/libs/mmdparser.module.js";
import { planSchema } from "../server/src/plan-schema.ts";
import { buildStarter, matchStarter, starters } from "../src/starters.ts";
import { VMDExporter } from "../src/engine/VMDExporter.ts";
import { constraintNotice } from "../src/engine/MotionTracks.ts";
import { makeRig, passage } from "./helpers/motion-rig.mjs";
import { compare } from "./helpers/motion-metrics.mjs";

const rig = makeRig();

test("every Builder setting resolves to an editable, valid program", () => {
  assert.equal(new Set(starters.map(clip => clip.type)).size, 9);
  for (const clip of starters) {
    assert.deepEqual(clip.plan, buildStarter({ clip, seconds: clip.plan.duration, intensity: "medium" }));
    for (let tick = 5; tick <= 50; tick++) {
      const seconds = tick / 10;
      const variants = new Set();
      for (const intensity of ["mild", "medium", "strong"]) {
        const settings = { clip, seconds, intensity };
        const plan = buildStarter(settings);
        const saved = planSchema.parse(JSON.parse(JSON.stringify(plan)));
        assert.equal(saved.duration, seconds);
        assert.ok(saved.operators.length > 1);
        assert.equal(rig.load(saved).duration, seconds);
        variants.add(JSON.stringify(saved.operators));
        if ([5, 31, 50].includes(tick)) assert.deepEqual(matchStarter(saved), settings);
      }
      assert.equal(variants.size, 3, clip.name);
    }
  }
  const custom = structuredClone(starters[0].plan);
  custom.operators.pop();
  assert.equal(matchStarter(custom), undefined);
});

test("all nine Library defaults survive saving, seeking and 30 fps VMD replay", () => {
  for (const { name, plan } of starters) {
    const rows = rig.run(plan, 30, false);
    const motion = rig.load(planSchema.parse(JSON.parse(JSON.stringify(plan))));
    assert.equal(constraintNotice(motion), null, name);
    for (const frame of [rows.at(-1), rows[0], rows[Math.floor(rows.length / 2)]])
      assert.deepEqual(rig.sample(frame.t, false), frame, name);
    const bytes = VMDExporter.export(motion, rig.player);
    const keys = new Parser().parseVmd(bytes.buffer, true).motions;
    const replay = rig.run(passage(keys, 0, rows.length - 1), 30, false);
    const errors = compare(rows, replay, rig.height);
    assert.ok(errors.position.max < 1e-4 && errors.rotation.max < .001 && errors.fingers.max < 1e-4, name);
  }
});
