import { createServer } from "vite";
import { browserTools } from "./studio.mjs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
const { chromium } = browserTools();

import { gunzipSync } from "node:zlib";
export async function capture(dir, list, tasks = process.argv.slice(2)) {
  const read = (n) => JSON.parse(readFileSync(dir + n + ".json"));
  const server = await createServer({ server: { port: 5201, host: "127.0.0.1", hmr: false, watch: null } });
  await server.listen();
  let browser;
  try {
    browser = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader"] });
    const page = await browser.newPage();
    page.on("pageerror", (e) => console.error(e.message));
    page.on("console", (e) => {
      if (e.type() === "error") console.error(e.text().slice(0, 200));
    });
    await page.route("**/stage4-render", (route) =>
      route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Motion QA</title>" }),
    );
    await page.goto(server.resolvedUrls.local[0] + "stage4-render");
    await page.evaluate(async () => {
      const T = await import("/node_modules/three/build/three.module.js");
      const { MMDLoader } = await import("/node_modules/three/examples/jsm/loaders/MMDLoader.js");
      const { MMDAnimationHelper } = await import(
        "/node_modules/three/examples/jsm/animation/MMDAnimationHelper.js"
      );
      const { CCDIKSolver } = await import("/node_modules/three/examples/jsm/animation/CCDIKSolver.js");
      const { MotionPlayer } = await import("/src/engine/MotionPlayer.ts");
      const { loadMannequin } = await import("/src/engine/Mannequin.ts");
      const manager = new T.LoadingManager();
      const done = new Promise((resolve) => (manager.onLoad = resolve));
      const mesh = await new MMDLoader(manager).loadAsync("/models/cyrene.pmx");
      await done;
      const display = await loadMannequin(mesh);
      const scene = new T.Scene();
      scene.background = new T.Color(0x192930);
      const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      const width = 480,
        height = 568;
      renderer.setSize(width, height);
      const camera = new T.PerspectiveCamera(32, width / height, 0.1, 250);
      const sky = new T.HemisphereLight(0xf2fdff, 0x758894, 1.55),
        sun = new T.DirectionalLight(0xfff3e3, 1.7);
      sun.position.set(-20, 42, 29);
      const ground = new T.Mesh(
        new T.PlaneGeometry(200, 200),
        new T.MeshStandardMaterial({ color: 0x243939, roughness: 0.95 }),
      );
      ground.rotation.x = -Math.PI / 2;
      const grid = display.children.find((c) => c.isGridHelper);
      scene.add(mesh, display, ground, sky, sun, new T.AmbientLight(0xffffff, 0.42));
      if (grid) scene.add(grid);
      mesh.frustumCulled = false;
      const helper = new MMDAnimationHelper(),
        data = mesh.geometry.userData.MMD;
      const order = helper._sortBoneDataArray(data.bones.slice()),
        ik = new CCDIKSolver(mesh, data.iks),
        grants = helper.createGrantSolver(mesh);

      let players = [];
      window.setPlans = (plans) => {
        mesh.pose();
        players = plans.map((plan) => {
          const player = new MotionPlayer(mesh);
          player.loadMotion(plan);
          return player;
        });
      };
      const out = document.createElement("canvas");
      out.width = width;
      out.height = height;
      const c = out.getContext("2d");
      window.render = (frame, views, labels, total) => {
        const proof = [];
        out.width = players.length * width;
        out.height = height + 96;
        c.fillStyle = "#0d1a24";
        c.fillRect(0, 0, out.width, out.height);
        for (const [i, player] of players.entries()) {
          const [az, y, dist, cyrene = false, elev = 0.03, x = 0, z = 0] = views[i];
          mesh.visible = cyrene;
          display.visible = !cyrene;
          camera.position.set(
            x + dist * Math.sin(az) * Math.cos(elev),
            y + dist * Math.sin(elev),
            z + dist * Math.cos(az) * Math.cos(elev),
          );
          camera.lookAt(x, y, z);

          player.update(frame / 30);
          helper._animatePMXMesh(mesh, order, ik, grants);
          mesh.updateMatrixWorld(true);
          renderer.render(scene, camera);
          c.drawImage(renderer.domElement, i * width, 48);
          c.fillStyle = i ? "#7ae6d2" : "#ffbd8a";
          c.font = "600 19px Segoe UI";
          c.fillText(labels[i], i * width + 22, 31);
          c.fillStyle = "#48616d";
          if (i) c.fillRect(i * width, 0, 1, height + 48);
          const names = ["下半身", "右手首", "左手首", "右足首D", "左足首D", "頭"];
          const points = Object.fromEntries(
            names.map((n) => [n, mesh.skeleton.getBoneByName(n).getWorldPosition(new T.Vector3()).toArray()]),
          );
          proof.push(points);
        }
        c.fillStyle = "#e5eef4";
        c.font = "16px Consolas";
        c.fillText(
          (frame / 30).toFixed(2) + " s    F" + String(frame).padStart(3, "0") + " / " + total + "    30 fps",
          20,
          height + 78,
        );
        c.fillStyle = "#334653";
        c.fillRect(344, height + 69, out.width - 366, 4);
        c.fillStyle = "#64dabd";
        c.fillRect(344, height + 69, ((out.width - 366) * frame) / total, 4);
        return [out.toDataURL("image/jpeg", 0.97), proof];
      };
    });
    const ff =
      process.env.FFMPEG ?? "test-results/stage1/tools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v9.0.2.exe";
    const prefix = (id) => (id === "before" ? id : "solved/" + id);
    for (const [key, [ids, labels, view]] of Object.entries(list)) {
      if (tasks.length && !tasks.includes(key)) continue;
      const plans = ids.map((id) => read(prefix(id) + ".compiled"));
      const poses = ids.map((id) =>
        JSON.parse(gunzipSync(readFileSync(dir + prefix(id) + ".gz"))).filter((_, i) => i % 4 === 0),
      );
      const total = Math.max(...poses.map((p) => p.length)) - 1;
      await page.evaluate((p) => window.setPlans(p), plans);
      const processVideo = spawn(
        ff,
        [
          "-loglevel",
          "error",
          "-y",
          "-f",
          "image2pipe",
          "-framerate",
          "30",
          "-vcodec",
          "mjpeg",
          "-i",
          "pipe:0",
          "-pix_fmt",
          "yuv420p",
          "-vcodec",
          "libx264",
          "-preset",
          "fast",
          "-crf",
          "16",
          "-movflags",
          "+faststart",
          dir + key + ".mp4",
        ],
        { stdio: ["pipe", "ignore", "inherit"] },
      );
      const finished = once(processVideo, "close");
      let err = 0;
      for (let i = 0; i <= total; i++) {
        const q = poses[0][i]?.q.全ての親;
        const camera = key === "shoes" ? [view[0] + 2 * Math.atan2(q[1], q[3]), ...view.slice(1)] : view;
        const [jpg, check] = await page.evaluate(
          (args) => window.render(...args),
          [i, Array.isArray(camera[0]) ? camera : ids.map(() => camera), labels, total],
        );
        for (const [j, bones] of check.entries())
          for (const [n, p] of Object.entries(bones))
            err = Math.max(err, Math.hypot(...p.map((x, k) => x - (poses[j][i] ?? poses[j].at(-1)).p[n][k])));
        if (err > 1e-5) throw Error("Rig mismatch " + key + " " + err + " " + i);
        const bytes = Buffer.from(jpg.split(",")[1], "base64");
        if (!processVideo.stdin.write(bytes)) await once(processVideo.stdin, "drain");
        if (i === Math.round(total * 0.57)) writeFileSync(dir + key + ".jpg", bytes);
      }
      processVideo.stdin.end();
      if ((await finished)[0] !== 0) throw Error("Encoding failed");
      writeFileSync(dir + key + ".sync.json", JSON.stringify({ ids, labels, view, frames: total + 1, err }));
      console.log(key, total + 1, err);
    }
  } finally {
    await browser?.close();
    await server.close();
  }
}
