import { controls, viewerChecks } from "./helpers/studio-generation.mjs";
import { studio, duration } from "./helpers/studio.mjs";
import { chain, scripts, prompt, invalid, arm, score } from "./helpers/choreography-fixtures.mjs";
import { generateWithOpenAI } from "../server/src/generation.ts";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs";
const root = "test-results/stage4/";
fs.mkdirSync(root, { recursive: true });
const save = (name, data) => fs.writeFileSync(root + name + ".json", JSON.stringify(data, null, 2));
const live = process.argv.includes("--live");
const more = "From there, lift your left hand and keep it up.";
const script = new Map([
  ...Object.values(scripts),
  ...chain,
  [more, score(1, [arm("left", "raised", 0, 1)], { initial: "continue" })],
  ["Conflicting gestures", invalid.conflict],
]);
const revision = process.argv.includes("--revised");
const results = revision ? JSON.parse(fs.readFileSync(root + "live.json")) : {};
let calls = 0;
if (live) {
  process.loadEnvFile(".env.openai.local");
  if (fs.existsSync(".env")) process.loadEnvFile(".env");
  console.log("Configured model", process.env.OPENAI_MODEL || "gpt-6-luna");
}
const generator = live
  ? async (kind, prompt, options) => {
      if (++calls > 2) throw Error("Live call budget exhausted");
      const value = await generateWithOpenAI(kind, prompt, options);
      save("provider" + (calls + (revision ? 2 : 0)), { prompt, output: JSON.parse(value) });
      return value;
    }
  : async (kind, prompt) => {
      assert.equal(kind, "plan");
      if (!script.has(prompt)) throw Error("Missing fixture");
      return JSON.stringify({ result: script.get(prompt) });
    };
const { generate, screenshot } = controls(root);
const { check, further } = viewerChecks({ root, prompt, results, chain, more, save });
async function run({ page, url, context }) {
  results.url = url;
  if (live) {
    for (const [i, text] of [prompt, scripts.mirror[0]].entries()) {
      const id = "live" + (i + (revision ? 3 : 1));
      const result = (results[id] = await generate(page, text));
      console.log(id, result.status, result.error ?? JSON.stringify(result.intent));
      save("live", results);
      if (result.plan) {
        try {
          await duration(page, result.intent.duration);
          await screenshot(page, id, result.intent.duration * 0.68);
          result.viewer = true;
        } catch {
          result.viewer = false;
        }
        result.notice = await page.getByRole("alert").allTextContents();
        save("live", results);
      }
    }
    return;
  }
  await check({ page, url, context });
}
await studio(generator, run, root + "studio-" + randomUUID() + ".sqlite");

if (!live) await studio(generator, further);
