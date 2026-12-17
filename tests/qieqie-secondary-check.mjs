// Measure the simulated motion in isolation. Hold the animated skeleton in its
// bind pose so a camera move, turn or arm swing cannot count as a cloth spike.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Quaternion, Vector3 } from "three";
import { Parser } from "three/examples/jsm/libs/mmdparser.module.js";
import { makeRig } from "./helpers/motion-rig.mjs";
import { qieqieOutput } from "./helpers/physics-timing.mjs";

const base = "test-results/qieqie-full";
const [trial = qieqieOutput, ...references] = process.argv.slice(2);
const dirs = new Set([...(references.length ? references : ["hz180"]), trial]);
const model = "public/models/cyrene.pmx";
const { mesh } = makeRig(model);
const { geometry, skeleton } = mesh;
const { materials } = new Parser().parsePmx(Uint8Array.from(readFileSync(model)).buffer, true);
const { skinIndex, skinWeight, position } = geometry.attributes;
const groups = {
  frontHair: /刘海|侧长?髪|翘髪|^右後髪1-11$/,
  rearHair: /後髪|后髪/,
  ear: /耳环|耳羽饰/,
  pendant: /发饰坠|发饰长穗/,
  headpiece: /发饰/,
  neck: /颈花/,
  wrist: /手环/,
  brooch: /胸飾/,
  sleeves: /袖/,
  veil: /头纱/,
  train: /後.*紗|後中裙/,
  skirt: /裙/,
  bodice: /胸/,
};
const ids = JSON.parse(readFileSync(join(base, trial, "stage/secondary.json")));
const byBone = new Map();
const sections = Object.keys(groups).map(name => ({ name, offsets: [], vertices: new Set() }));
for (const [i, id] of ids.entries()) {
  const bone = skeleton.bones[id];
  const section = sections.find(s => groups[s.name].test(bone.name));
  assert(section, "Unknown secondary bone " + bone.name);
  section.offsets.push(7 * i);
  byBone.set(bone, section);
}
for (const group of geometry.groups) {
  if (!materials[group.materialIndex].diffuse[3]) continue;
  for (let i = group.start; i < group.start + group.count; ++i) {
    const v = geometry.index.getX(i);
    for (let j = v * 4; j < v * 4 + 4; ++j) {
      if (!skinWeight.array[j]) continue;
      for (let b = skeleton.bones[skinIndex.array[j]]; byBone.has(b); b = b.parent) {
        byBone.get(b).vertices.add(v);
      }
    }
  }
}

// The same linear blend as the PMX vertex shader, using its packed matrices.
function skin(v, out, j) {
  const m = skeleton.boneMatrices;
  const x = position.getX(v), y = position.getY(v), z = position.getZ(v);
  let a = 0, b = 0, c = 0;
  for (let i = 4 * v; i < 4 * v + 4; i++) {
    const w = skinWeight.array[i];
    if (!w) continue;
    const k = skinIndex.array[i] * 16;
    a += w * (x * m[k] + y * m[k+4] + z * m[k+8] + m[k+12]);
    b += w * (x * m[k+1] + y * m[k+5] + z * m[k+9] + m[k+13]);
    c += w * (x * m[k+2] + y * m[k+6] + z * m[k+10] + m[k+14]);
  }
  out[j] = a;
  out[j+1] = b;
  out[j+2] = c;
}

const distance = (a, b, j) => Math.sqrt((a[j]-b[j])**2 + (a[j+1]-b[j+1])**2 + (a[j+2]-b[j+2])**2);
const limits = { jumpDegrees: 40, spikeUnits: 0.25, smallSpikeUnits: 0.05 };
const frames = 5762, stride = ids.length * 7;
function inspect(dir) {
  const path = join(base, dir, "stage");
  assert.deepEqual(JSON.parse(readFileSync(join(path, "secondary.json"))), ids);
  const bytes = readFileSync(join(path, "secondary.bin"));
  const data = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
  assert.equal(data.length, stride * frames);
  assert(data.every(Number.isFinite));
  const last = new Quaternion(), point = new Vector3();
  const state = sections.map(({ name, offsets, vertices }) => ({
    offsets, vertices: [...vertices],
    history: Array.from({ length: 3 }, () => new Float64Array(3 * vertices.size)),
    result: { name, bones: offsets.length, vertices: vertices.size, jumpFrames: 0,
      maxDegrees: 0, rmsDegrees: 0, spikeFrames: 0, smallSpikeFrames: 0, maxSpike: 0, at: null },
  }));
  for (let f = 0; f < frames; ++f) {
    for (const { offsets, result } of state) {
      let peak = 0;
      for (const offset of offsets) {
        const bone = skeleton.bones[ids[offset / 7]];
        const index = stride * f + offset;
        last.copy(bone.quaternion);
        bone.position.fromArray(data, index);
        bone.quaternion.fromArray(data, index + 3);
        assert(Math.abs(bone.quaternion.lengthSq() - 1) < 1e-5);
        bone.quaternion.normalize();
        if (!f) continue;
        const angle = last.angleTo(bone.quaternion) * 180 / Math.PI;
        result.rmsDegrees += angle ** 2;
        peak = Math.max(peak, angle);
      }
      if (peak > limits.jumpDegrees) result.jumpFrames++;
      result.maxDegrees = Math.max(result.maxDegrees, peak);
    }
    mesh.updateMatrixWorld(true);
    skeleton.update();
    for (const { history, result, vertices } of state) {
      const curr = history[f % 3], prev = history[(f+2) % 3], older = history[(f+1) % 3];
      let spike = 0;
      for (let i = 0; i < vertices.length; ++i) {
        const j = 3 * i;
        skin(vertices[i], curr, j);
        if (!f && i === 0) {
          mesh.getVertexPosition(vertices[i], point);
          assert(distance(curr, point.toArray(), 0) < 1e-4);
        }
        if (f < 2) continue;
        // A large outbound AND return step, discounting net travel.
        spike = Math.max(spike, Math.min(distance(curr, prev, j), distance(prev, older, j))
          - distance(curr, older, j));
      }
      if (spike > limits.spikeUnits) result.spikeFrames++;
      if (spike > limits.smallSpikeUnits) result.smallSpikeFrames++;
      if (spike > result.maxSpike) {
        result.maxSpike = spike;
        result.at = f - 1;
      }
    }
  }
  const results = state.map(({ result: r }) => ({
    ...r, rmsDegrees: Math.sqrt(r.rmsDegrees / (r.bones * (frames - 1))),
  }));
  console.log(dir);
  console.table(results.map(r => Object.fromEntries(Object.entries(r).map(([k,v]) =>
    [k, typeof v === "number" ? +v.toFixed(4) : v]))));
  return results;
}
const results = Object.fromEntries([...dirs].map(dir => [dir, inspect(dir)]));
writeFileSync(join(base, trial, "secondary-check.json"), JSON.stringify({ frames, limits, results }, null, 2));
// Regression checks for this choreography. Preserve real secondary motion,
// and report smaller reversals separately from the large out-and-back jumps.
if (trial === qieqieOutput) {
  for (const section of results[trial]) {
    assert(section.rmsDegrees > 0.1, section.name + " stopped moving");
    assert.equal(section.jumpFrames, 0, section.name + " rotated abruptly");
    if (section.name === "veil") continue; // Cyrene's head veil material is hidden.
    assert(section.vertices > 0, section.name + " has no visible vertices");
    assert.equal(section.spikeFrames, 0, section.name + " mesh jumped");
  }
}
