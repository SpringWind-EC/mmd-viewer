// Compute vertical field of view for the complete dance, including simulated
// hair and dress. Accept an optional secondary-cache subdirectory.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MathUtils, Matrix4, PerspectiveCamera, Vector3 } from "three";
import { Parser } from "three/examples/jsm/libs/mmdparser.module.js";
import { makeRig } from "./motion-rig.mjs";
import { qieqieOutput } from "./physics-timing.mjs";
import { isHem, settleHem } from "./hem-contact.mjs";

const dir = "test-results/qieqie-full";
const cache = process.argv[2] ?? qieqieOutput + "/stage";
const output = process.argv[3] ?? join(cache, "..");
const read = name => JSON.parse(readFileSync(join(dir, name)));
const timing = join(cache, "timing.json");
const stable = existsSync(join(dir, timing)) && Boolean(read(timing).filter);
const centers = read("camera.json");
const indices = read(join(cache, "secondary.json"));
const binary = readFileSync(join(dir, cache, "secondary.bin"));
const data = new Float32Array(binary.buffer, binary.byteOffset, binary.length / 4);
assert.equal(data.length, centers.length * indices.length * 7);
const model = "public/models/cyrene.pmx";
const rig = makeRig(model);
const motion = rig.load(read("Cyrene-Qieqie.json"));
assert.equal(centers.length, Math.round(motion.duration * 30) + 1);
const { skeleton, geometry } = rig.mesh;
const pmx = new Parser().parsePmx(Uint8Array.from(readFileSync(model)).buffer, true);
const visible = new Set(), hem = new Uint8Array(geometry.attributes.position.count);
for (const group of geometry.groups) {
  const material = pmx.materials[group.materialIndex];
  if (material.diffuse[3] === 0) continue;
  const settle = stable && isHem(material.name);
  for (let i = group.start; i < group.start + group.count; i++) {
    const v = geometry.index.getX(i);
    visible.add(v);
    if (settle) hem[v] = 1;
  }
}
const vertices = [...visible];
const { position, skinIndex, skinWeight } = geometry.attributes;
const camera = new PerspectiveCamera(17.6, 16 / 9, 0.1, 300);
const projection = new Matrix4(), point = new Vector3();
function projectedRadius([x, z], frame) {
  // Same camera as the browser, offset by +10 to use model-space coordinates.
  camera.position.set(x, 14.2, z + 82);
  camera.lookAt(x, 11, z);
  camera.updateMatrixWorld(true);
  projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  rig.sample(frame / 30, false);
  let offset = frame * indices.length * 7;
  for (const index of indices) {
    const bone = skeleton.bones[index];
    bone.position.fromArray(data, offset);
    bone.quaternion.fromArray(data, offset + 3).normalize();
    offset += 7;
  }
  rig.mesh.updateMatrixWorld(true);
  skeleton.update();
  // Mirror the shader's four weighted bone matrices. The PMX bind matrix
  // is identity here. Reuse its packed transforms for every visible vertex.
  const m = skeleton.boneMatrices;
  let radius = 0;
  for (const v of vertices) {
    const a = position.getX(v), b = position.getY(v), c = position.getZ(v);
    let px = 0, py = 0, pz = 0;
    for (let j = v * 4; j < v * 4 + 4; j++) {
      const w = skinWeight.array[j];
      if (!w) continue;
      const k = skinIndex.array[j] * 16;
      px += w * (a * m[k] + b * m[k + 4] + c * m[k + 8] + m[k + 12]);
      py += w * (a * m[k + 1] + b * m[k + 5] + c * m[k + 9] + m[k + 13]);
      pz += w * (a * m[k + 2] + b * m[k + 6] + c * m[k + 10] + m[k + 14]);
    }
    point.set(px, py, pz);
    if (hem[v]) settleHem(point);
    point.applyMatrix4(projection);
    radius = Math.max(radius, Math.abs(point.x), Math.abs(point.y));
  }
  return radius;
}

const radii = centers.map(projectedRadius);
const base = 1.082, margin = 0.95;
const gaussian = (i, sigma) => Math.exp(-0.5 * (i / sigma) ** 2);
// Spread each peak over 38 frames, then blend changes of the dominant peak.
// Compensate the exact peak attenuation of the second (smoothing) kernel.
const kernel = Array.from({ length: 81 }, (_, i) => gaussian(i - 40, 10));
const sum = kernel.reduce((a, w) => a + w, 0);
const gain = sum / kernel.reduce((a, w, i) => a + w * gaussian(i - 40, 38), 0);
const envelope = new Float64Array(radii.length + 80).fill(base);
for (const [i, radius] of radii.entries()) {
  const extra = (radius / margin - base) * gain;
  if (extra <= 0) continue;
  for (let j = 0; j < envelope.length; j++) {
    envelope[j] = Math.max(envelope[j], base + extra * gaussian(j - 40 - i, 38));
  }
}
const tangent = Math.tan(MathUtils.degToRad(camera.fov / 2));
const fov = radii.map((_, i) => {
  const scale = kernel.reduce((a, w, j) => a + w * envelope[i + j], 0) / sum;
  return 2 * MathUtils.radToDeg(Math.atan(scale * tangent));
});
const bound = Math.max(...fov.map((angle, i) => radii[i] * tangent / Math.tan(MathUtils.degToRad(angle / 2))));
assert.ok(bound <= margin + 1e-9, "Framing margin violated");
writeFileSync(join(dir, output, "framing.json"), JSON.stringify(fov));
console.log({ cache, frames: fov.length, min: Math.min(...fov), max: Math.max(...fov), bound });
