import { readVmd, passage } from "./motion-rig.mjs";
import { ready, duration, manual } from "./studio.mjs";
import { completePlan } from "../../src/engine/PlanChain.ts";
import assert from "node:assert/strict";
export function controls(root) {
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  async function generate(page, text) {
    await button(page, "AI").click();
    await page.locator("#motion-prompt").fill(text);
    const response = page.waitForResponse((r) => r.url().endsWith("/api/generate/plan"), { timeout: 105000 });
    await button(page, "Generate Motion Plan").click();
    const r = await response;
    const data = await r.json();
    await button(page, "Generate Motion Plan").waitFor();
    return {
      status: r.status(),
      bytes: Buffer.byteLength(r.request().postData()),
      responseBytes: (await r.body()).length,
      ...data,
    };
  }
  async function sample(page, times) {
    return page.evaluate(async (times) => {
      const out = [];
      for (const t of times) {
        window.__mmdQaProgress(t / window.__mmdQaDuration());
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const n = [
          "全ての親",
          "下半身",
          "左足首D",
          "右足首D",
          "右手首",
          "左手首",
          "右中指３",
          "左中指３",
          "上半身2",
        ];
        out.push({ t, p: window.__mmdQaBones(n), q: window.__mmdQaBoneRotations(n) });
      }
      return out;
    }, times);
  }
  async function screenshot(p, id, t) {
    await sample(p, [t]);
    await p.screenshot({ path: root + id + ".png" });
  }
  return { button, generate, sample, screenshot };
}
export function viewerChecks({ root, prompt, results, chain, more, save }) {
  const { button, generate, sample, screenshot } = controls(root);
  async function check({ page, url, context }) {
    results.url = url;
    const first = (results.primary = await generate(page, prompt));
    assert.equal(first.status, 200, first.error);
    await duration(page, 4);
    await screenshot(page, "scripted-viewer", 2.56);
    let plan = null;
    results.messages = [];
    for (const [i, [text]] of chain.entries()) {
      if (i === 1) {
        results.conflict = await generate(page, "Conflicting gestures");
        assert.equal(results.conflict.status, 422);
        assert.match(await page.getByRole("alert").first().textContent(), /Overlapping/);
        await duration(page, 1.6);
      }
      const r = await generate(page, text);
      assert.equal(r.status, 200, r.error);
      plan = completePlan(plan, r.plan);
      await duration(page, [1.6, 3.6, 6.4][i]);
      results.messages.push(r);
    }
    results.direct = plan;
    const times = [6.4, 0, 1.59, 1.6, 1.61, 3.59, 3.6, 3.61, 3.8, 4.16, 4.54, 4.91, 5.1, 5.86, 0.71, 2.4, 0];
    results.poses = await sample(page, times);
    // Sixth call in a minute has to leave the previous draft alone.
    const rate = (results.rate = await generate(page, prompt));
    assert.equal(rate.status, 429);
    assert.match(await page.getByRole("alert").first().textContent(), /limit/);
    await button(page, "Manual JSON").click();
    await manual(page, {
      duration: 1,
      operators: [
        { type: "reach", effector: "left_hand", anchor: "head", offset: { right: -1, up: 1, forward: 1 } },
      ],
    });
    await page.getByText(/safe reach/).waitFor({ timeout: 6000 });
    await duration(page, 6.4);
    await page.getByText("My profile").click();
    await page.getByLabel("Current draft name").fill("Step · turn · wave twice");
    await button(page, "Save plan").click();
    await page.getByText("Motion plan saved to your library.").waitFor();
    await page.close();
    const fresh = await context.newPage();
    await fresh.goto(url + "profile");
    await fresh.reload();
    await button(fresh, "Open").click();
    await ready(fresh);
    await duration(fresh, 6.4);
    results.reopened = (await (await context.request.get(url + "api/plans")).json()).plans[0].plan;
    assert.deepEqual(results.reopened, plan);
    assert.deepEqual(await sample(fresh, times), results.poses);
    results.notice = await fresh.getByRole("alert").allTextContents();
    const download = fresh.waitForEvent("download");
    await button(fresh, "Download VMD").click();
    await (await download).saveAs(root + "viewer.vmd");
    await screenshot(fresh, "reopened-viewer", 4.15);
    await manual(fresh, {
      duration: 1,
      continuePrevious: true,
      operators: [{ type: "pose_wrist", side: "left", tilt: 18 }],
    });
    await duration(fresh, 7.4);
    await fresh.getByText("My profile").click();
    await fresh.getByText("Open studio").click();
    await ready(fresh);
    await duration(fresh, 7.4);
    await manual(fresh, { duration: 1, operators: [{ type: "pose_head", yaw: 20 }] });
    await duration(fresh, 1);
    results.remountSeconds = 7.4;
    results.independentSeconds = 1;
    // Reparse the actual download through the local VMD reader. Reapply the
    // resulting dense clip in Manual JSON, then seek the viewer out of order.
    const imported = passage(readVmd(root + "viewer.vmd"), 0, 192);
    await manual(fresh, imported);
    await duration(fresh, 6.4);
    const grid = [192, 0, 47, 48, 49, 108, 110, 114, 125, 136, 147, 153, 175, 20, 0].map((i) => i / 30);
    const vmdPoses = await sample(fresh, grid);
    await manual(fresh, results.reopened);
    await fresh.getByText(/3 segments/).waitFor();
    const reopened = await sample(fresh, grid);
    results.browserVmdMax = Math.max(
      ...vmdPoses.flatMap(({ p }, i) =>
        Object.keys(p).map((n) => Math.hypot(...p[n].map((v, j) => v - reopened[i].p[n][j]))),
      ),
    );
    assert.ok(results.browserVmdMax < 1e-5, String(results.browserVmdMax));
    await fresh.close();
    save("viewer", results);
    console.log("Viewer, profile, fresh playback, download and failed requests passed", url);
  }
  async function further({ page: fresh }) {
    const missing = await generate(fresh, chain[1][0]);
    assert.equal(missing.status, 422);
    results.missing = missing;
    await button(fresh, "Manual JSON").click();
    await manual(fresh, results.reopened);
    await duration(fresh, 6.4);
    const extra = (results.extended = await generate(fresh, more));
    assert.equal(extra.status, 200);
    await duration(fresh, 7.4);
    const independent = (results.independent = await generate(fresh, prompt));
    assert.equal(independent.status, 200);
    await duration(fresh, 4);
    // Exercise the actual preflight before the proxy can reset a rejected upload.
    await fresh.locator("#motion-prompt").fill("舞".repeat(100000));
    await button(fresh, "Generate Motion Plan").click();
    await fresh.getByText(/300,000 UTF-8/).waitFor({ timeout: 5000 });
    results.oversize = await fresh.getByRole("alert").first().textContent();
    await duration(fresh, 4);
    save("viewer", results);
    console.log("Generation after saved sequence, restart and oversize alert passed");
  }
  return { check, further };
}
