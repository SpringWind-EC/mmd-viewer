import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Vector3, Quaternion } from "three";
import { makeRig } from "./helpers/motion-rig.mjs";
import { springChain } from "./helpers/spring-chain.mjs";
import { finishSecondary } from "./helpers/cyrene-physics.mjs";
import { qieqieOutput } from "./helpers/physics-timing.mjs";

const dir = "test-results/qieqie-full/";
const input = dir + (process.argv[2] ?? qieqieOutput + "/bullet") + "/";
const out = dir + (process.argv[3] ?? qieqieOutput + "/stage") + "/";
const ids = JSON.parse(readFileSync(input + "secondary.json"));
const binary = readFileSync(input + "secondary.bin");
const data = new Float32Array(binary.buffer, binary.byteOffset, binary.length / 4);
const { bones, mesh } = makeRig();
const stride = ids.length * 7;
const frames = data.length / stride;
const timing = existsSync(input + "timing.json") ? JSON.parse(readFileSync(input + "timing.json")) : null;
if (!Number.isInteger(frames) || !frames || (timing && timing.frames !== frames)) {
  throw Error("Unexpected bake length");
}
if ((!timing?.solver || frames !== 5762) && !process.argv[3]) throw Error("Supply a separate output for this bake");

// Keep the rear strands, their branches and their attached jewelry in the
// same Bullet simulation. Old caches need the original rear-hair replacement.
const settings = timing?.solver ? { filter: finishSecondary(mesh, ids, data) } : legacyHair();
if (!data.every(Number.isFinite)) throw Error("Invalid secondary cache");
mkdirSync(out, { recursive: true });
writeFileSync(out + "secondary.bin", binary);
writeFileSync(out + "secondary.json", JSON.stringify(ids));
if (timing) writeFileSync(out + "timing.json", JSON.stringify({ ...timing, ...settings }, null, 2));

function legacyHair() {
  const excluded = new Set(timing?.disabledColliders?.map(c => c.bone));
  const spheres = [["上半身2", 1.8], ["上半身", 1.5], ["下半身", 2.1]].filter(([bone]) => !excluded.has(bone));
  const chains = [["左後髪", 9], ["中后髪", 11], ["右後髪", 9]].map(([prefix, length]) => {
    const links = Array.from({ length }, (_, i) => bones[prefix + "1-" + (i + 1)]);
    const offsets = links.map(b => ids.indexOf(mesh.skeleton.bones.indexOf(b)) * 7);
    if (offsets.some(i => i < 0)) throw Error("Missing secondary bone");
    return { links, offsets, update: springChain(links) };
  });
  const head = new Vector3(), orientation = new Quaternion(), origin = new Vector3();
  let frame = 0;
  parts: for (const part of [0, 1, 2]) {
    const rows = JSON.parse(gunzipSync(readFileSync(dir + "solved" + part + ".json.gz")));
    for (const { p, q } of rows) {
      if (frame === frames) break parts;
      head.fromArray(p.頭);
      orientation.fromArray(q.頭);
      const colliders = spheres.map(([name, radius]) => ({ center: new Vector3(...p[name]), radius }));
      for (const { links, offsets, update } of chains) {
        update(origin.copy(links[0].position).applyQuaternion(orientation).add(head), orientation, colliders);
        links.forEach((b, j) => {
          const i = frame * stride + offsets[j];
          b.position.toArray(data, i);
          b.quaternion.toArray(data, i + 3);
        });
      }
      frame++;
    }
  }
  if (frame !== frames) throw Error("Incomplete secondary cache");
  return { spheres };
}
