import assert from "node:assert/strict";
import { studio, duration, ready } from "./helpers/studio.mjs";

await studio(async () => { throw Error("Unexpected AI request"); }, async ({page, url, context}) => {
  const errors = [];
  const requests = [];
  const track = request => {
    const path = new URL(request.url()).pathname;
    if (/^\/(models|motions)\//.test(path)) requests.push(path);
  };
  page.on("pageerror", e => errors.push(e.message));
  page.setDefaultTimeout(12000);
  const click = name => page.getByRole("button", {name, exact:true}).click();
  const go = name => page.getByRole("link", {name, exact:true}).click();
  const slider = page.getByRole("slider", {name:"Motion timeline"});
  const canvas = page.locator(".mmd-stage canvas");
  const original = await canvas.elementHandle();
  const view = () => page.evaluate(() => {
    const bones = window.__mmdQaBones(["頭","右手首","左足首D"]);
    let cameraPose;
    window.__mmdQaCapture(1, ({camera}) => {
      cameraPose = [...camera.position.toArray(), ...camera.quaternion.toArray()];
    });
    window.__mmdQaCapture(null);
    return {bones, cameraPose};
  });
  const sameCanvas = async () => {
    assert.equal(await canvas.evaluate((node, first) => node === first, original), true, "WebGL canvas replaced");
    assert.deepEqual(requests, [], "Viewer requested model assets again");
  };

  // Direct visits to non-viewer routes should stay lightweight.
  const cold = await context.newPage();
  cold.on("request", track);
  await cold.goto(url + "library");
  await cold.getByRole("searchbox").waitFor();
  assert.equal(await cold.locator("canvas").count(), 0);
  assert.deepEqual(requests, []);
  await cold.close();

  await duration(page, 3);
  await click("Cyrene");
  await click("Floor grid");
  await click("Camera views");
  await page.getByRole("menuitem", {name:"Left", exact:true}).click();
  await click("Go to end");
  await page.waitForFunction(() => document.querySelector('[aria-label="Motion timeline"]').value === "3");
  const input = page.locator("#motion-json");
  await input.fill("unfinished edits");
  await page.waitForLoadState("networkidle");
  const before = await view();
  page.on("request", track);
  await go("Library");
  await page.getByRole("searchbox").waitFor();
  await go("Studio");
  await canvas.waitFor();
  await sameCanvas();
  assert.equal(await input.inputValue(), "unfinished edits");
  assert.equal(await slider.inputValue(), "3");
  assert.equal(await page.locator(".model-view").getAttribute("data-model"), "cyrene");
  assert.equal(await page.getByRole("button", {name:"Floor grid"}).getAttribute("aria-pressed"), "false");
  const after = await view();
  assert.deepEqual(after.bones, before.bones);
  after.cameraPose.forEach((value,i) => assert.ok(Math.abs(value - before.cameraPose[i]) < 1e-8,
    "Camera changed on axis " + i + " from " + before.cameraPose[i] + " to " + value));

  await click("Mannequin");
  await ready(page);
  await click("Play");
  await page.waitForFunction(() => document.querySelector('[aria-label="Motion timeline"]').valueAsNumber > 0.1);
  await go("Library");
  await page.getByRole("searchbox").waitFor();
  const wrist = () => page.evaluate(() => window.__mmdQaBones(["右手首"]));
  const hiddenPose = await wrist();
  await page.waitForTimeout(450);
  assert.deepEqual(await wrist(), hiddenPose, "Playback advanced under the library");
  await page.goBack();
  await canvas.waitFor();
  await sameCanvas();
  await click("Pause");
  await go("Library");
  await page.getByRole("heading", {name:"Motion library"}).waitFor();
  await click("Open Quick jab");
  await duration(page, 1.5);
  await sameCanvas();
  assert.equal(JSON.parse(await input.inputValue()).duration, 1.5);
  await go("My profile");
  await click("Save plan");
  await page.getByText("Motion plan saved to your library.").waitFor();
  await go("Library");
  await page.getByRole("heading", {name:"Motion library"}).waitFor();
  await click("Open Friendly wave");
  await duration(page, 3);
  await go("My profile");
  await click("Open");
  await duration(page, 1.5);
  await sameCanvas();
  assert.equal(JSON.parse(await input.inputValue()).duration, 1.5);
  await go("Dev lab");
  await page.waitForFunction(() => !!window.__mmdLab);
  await sameCanvas();
  await go("Studio");
  await page.waitForFunction(() => !window.__mmdLab);
  await sameCanvas();
  assert.deepEqual(errors, []);
  console.log("Navigation preserved the live canvas, camera, pose and edits. No model requests on navigation.");
});
