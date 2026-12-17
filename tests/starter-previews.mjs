// Recreate the local library artwork from the actual mannequin and motion plans.
import { mkdirSync, writeFileSync } from "node:fs";
import { studio, manual, duration } from "./helpers/studio.mjs";
import { starters } from "../src/starters.ts";

mkdirSync("public/previews", { recursive: true });
await studio(undefined, async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 850 });
  for (const clip of starters) {
    await manual(page, clip.plan);
    await duration(page, clip.plan.duration);
    const frame = await page.evaluate(({ pose, type }) => {
      const canvas = window.__mmdQaCapture(pose, ({ scene, camera, renderer }) => {
        scene.background = null;
        scene.children.filter(o => o.geometry?.type === "PlaneGeometry").forEach(o => o.visible = false);
        renderer.setSize(480, 480, false);
        camera.aspect = 1;
        camera.updateProjectionMatrix();
        const angle = type === "run_forward" ? 1.14 : type === "bow" ? .9 : type === "left_jab" ? .92 : -.46;
        camera.position.set(31 * Math.sin(angle), 3, 31 * Math.cos(angle));
        camera.lookAt(0, type === "wave_right" || type === "photo_peace_sign" ? 1.5 : .2, 0);
      });
      const data = canvas.toDataURL("image/webp", .93).split(",")[1];
      window.__mmdQaCapture(null);
      return data;
    }, clip);
    writeFileSync("public/previews/" + clip.type + ".webp", Buffer.from(frame, "base64"));
  }
});
