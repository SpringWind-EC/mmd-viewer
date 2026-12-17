import { controls, viewerChecks } from "./helpers/studio-generation.mjs";
import { studio, duration, manual } from "./helpers/studio.mjs";
import { chain, scripts, prompt as request } from "./helpers/movement-fixtures.mjs";
import { invalid, arm, score } from "./helpers/choreography-fixtures.mjs";
import { generateWithOpenAI } from "../server/src/generation.ts";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs";
const root = "test-results/stage5/";
fs.mkdirSync(root, { recursive: true });
const save = (name, data) => fs.writeFileSync(root + name + ".json", JSON.stringify(data, null, 2));
const live = process.argv.includes("--live");
const prompt = scripts.natural4[0];
const more = "From there, lift your left hand and keep it up.";
const script = new Map([
  ...Object.values(scripts),
  ...chain,
  [more, score(1, [arm("left", "raised", 0, 1)], { initial: "continue" })],
  ["Conflicting gestures", invalid.conflict],
]);
const retry = live && process.argv.includes("--retry");
const results = retry ? JSON.parse(fs.readFileSync(root + "live.json")) : {};
let calls = 0;

const generator = live
  ? async (kind, prompt, options) => {
      const id = ++calls + (retry ? 2 : 0);
      const file = root + "provider" + id + ".json";
      if (calls > (retry ? 1 : 2)) throw Error("Live call budget exhausted");
      if (fs.existsSync(file)) {
        const cached = JSON.parse(fs.readFileSync(file));
        assert.equal(cached.prompt, prompt);
        return JSON.stringify(cached.output);
      }
      process.loadEnvFile(".env.openai.local");
      const value = await generateWithOpenAI(kind, prompt, options);
      save("provider" + id, { prompt, prior: options?.prior, output: JSON.parse(value) });
      return value;
    }
  : async (kind, prompt) => {
      assert.equal(kind, "plan");
      assert.ok(script.has(prompt));
      return JSON.stringify({ result: script.get(prompt) });
    };
const { generate, screenshot } = controls(root);
const { check, further } = viewerChecks({ root, prompt, results, chain, more, save });
async function run({ page, url, context }) {
  if (live) {
    if (retry) {
      await manual(page, results.live1.plan);
      await duration(page, 6);
    }
    for (const [i, text] of [request + " Take six seconds.", request + " Take four seconds."].entries()) {
      if (retry && i === 0) continue;
      const id = "live" + (i + (retry ? 2 : 1));
      const r = (results[id] = await generate(page, text));
      console.log(id, r.status, r.error ?? JSON.stringify(r.intent));
      save("live", results);
      if (r.plan) {
        try {
          await duration(page, r.intent.duration);
          await screenshot(page, id, r.intent.duration * 0.7);
          r.viewer = true;
        } catch {
          r.viewer = false;
        }
        r.notice = await page.getByRole("alert").allTextContents();
        save("live", results);
      }
    }
    return;
  }
  await check({ page, url, context });
}
await studio(generator, run, root + "studio-" + randomUUID() + ".sqlite");

if (!live) await studio(generator, further);
