import { browserTools } from "./helpers/studio.mjs";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const stage5 = process.argv.includes("--stage5");
const dir = stage5 ? "test-results/stage5/" : "test-results/stage4/",
  read = (n) => JSON.parse(readFileSync(dir + n + ".json"));
const metrics = read("metrics"),
  verification = read("verification"),
  requests = read("requests");
const ffmpeg =
  process.env.FFMPEG ?? "test-results/stage1/tools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v9.0.2.exe";
const clips = {},
  proof = {};
for (const name of readdirSync(dir).filter((n) => n.endsWith(".mp4"))) {
  const k = name.slice(0, -4);
  const clip = (clips[k] = read(k + ".sync"));
  const decoded = execFileSync(ffmpeg, ["-v", "error", "-xerror", "-i", dir + name, "-f", "framemd5", "-"], {
    encoding: "utf8",
  })
    .trim()
    .split(/\r?\n/)
    .filter((s) => !s.startsWith("#"));
  assert.equal(decoded.length, clip.frames);
  assert.ok(decoded.every((s, i) => +s.split(",")[2] === i));
  assert.ok(clip.err < 1e-5);
  proof[k] = { decoded: decoded.length, browserVsRig: clip.err, runs: [] };
}
writeFileSync(
  dir + "review-data.js",
  "const data=" + JSON.stringify({ clips, metrics, verification, requests }) + ";",
);
const browser = await browserTools().chromium.launch({
  channel: "chrome",
  args: ["--autoplay-policy=no-user-gesture-required"],
});
try {
  async function play(index, workers) {
    const p = await browser.newPage({ viewport: { width: 1440, height: 1060 } });
    p.on("pageerror", (e) => console.error(e.message));
    await p.goto(pathToFileURL(dir + "review.html").href);
    await p.waitForFunction(() => document.querySelector("video").readyState >= 2);
    await p.locator("#seek").evaluate((x) => {
      x.value = 69;
      x.dispatchEvent(new Event("input"));
    });
    await p.waitForFunction(() => !document.querySelector("video").seeking);
    if (!index) await p.screenshot({ path: dir + "review.png" });
    const buttons = await p.locator("#tabs button").all();
    assert.equal(buttons.length, Object.keys(clips).length);
    for (const [i, button] of buttons.entries()) {
      if (i % workers !== index) continue;
      await button.click();
      const k = p.url().split("#")[1];
      await p.waitForFunction(() => document.querySelector("video").readyState >= 2);
      await p.locator("#markers button").first().click();
      await p.locator("#next").click();
      await p.locator("#back").click();
      await p.waitForFunction(() => !document.querySelector("video").seeking);
      for (const rate of [1, 0.5]) {
        await p.selectOption("#speed", String(rate));
        const observed = await p.evaluate(async (rate) => {
          const v = document.querySelector("video");
          v.currentTime = 0;
          await new Promise((r) => (v.onseeked = r));
          const q = v.getVideoPlaybackQuality();
          const canvas = document.createElement("canvas"),
            c = canvas.getContext("2d");
          const width = 360,
            height = Math.round((width * v.videoHeight) / v.videoWidth);
          canvas.width = width * 3;
          canvas.height = height * 4;
          document.querySelector("#filmstrip")?.remove();
          canvas.id = "filmstrip";
          document.body.append(canvas);
          const times = [];
          function onFrame(now, { mediaTime }) {
            if (times.length < 12 && mediaTime >= (times.length * (v.duration - 0.05)) / 11 - 0.01) {
              c.drawImage(
                v,
                width * (times.length % 3),
                height * Math.floor(times.length / 3),
                width,
                height,
              );
              times.push(mediaTime);
            }
            if (!v.ended && times.length < 12) v.requestVideoFrameCallback(onFrame);
          }
          v.requestVideoFrameCallback(onFrame);
          const end = new Promise((resolve, reject) => {
            v.onended = resolve;
            v.onerror = reject;
            setTimeout(() => reject(Error("playback timeout")), 22000);
          });
          document.getElementById("play").click();
          await end;
          const done = v.getVideoPlaybackQuality();
          return {
            ended: v.ended,
            rate: v.playbackRate,
            duration: v.duration,
            frames: done.totalVideoFrames - q.totalVideoFrames,
            dropped: done.droppedVideoFrames - q.droppedVideoFrames,
            times,
          };
        }, rate);
        const stats = observed;
        await p.locator("#filmstrip").screenshot({ path: dir + k + "-" + rate + ".jpg", quality: 94 });
        await p.evaluate(() => window.scrollTo(0, 0));
        assert.equal(stats.ended, true);
        assert.equal(stats.rate, rate);
        assert.ok(Math.abs(stats.duration - clips[k].frames / 30) < 0.002);
        proof[k].runs.push(stats);
        writeFileSync(dir + "playback.json", JSON.stringify(proof, null, 2));
        console.log(k, rate, stats.dropped, stats.frames);
      }
    }
    await p.close();
  }
  const workers = stage5 ? 3 : 1;
  await Promise.all(Array.from({ length: workers }, (_, i) => play(i, workers)));
} finally {
  await browser.close();
}
