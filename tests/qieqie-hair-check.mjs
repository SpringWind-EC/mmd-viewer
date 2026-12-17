// Compare two caches on the same frame grid, optionally over a shorter opening.
// A jump is a diagnostic, not proof of a visible flicker. Also measure actual
// vertex excursions relative to the head, then review the worst frames on film.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { Quaternion, Vector3 } from "three";
import { makeRig } from "./helpers/motion-rig.mjs";
import { qieqieOutput } from "./helpers/physics-timing.mjs";

const root = "test-results/qieqie-full";
const read = name => JSON.parse(readFileSync(join(root, name)));
const [baseline = "hz180", trial = qieqieOutput, count = "5762"] = process.argv.slice(2);
const frames = Number(count), fps = 30;
assert(Number.isInteger(frames) && frames >= 105 && frames <= 5762);
if (frames !== 5762) assert(process.argv[3], "Supply a separate trial directory");
const { mesh, bones } = makeRig();
const { skeleton, geometry: g } = mesh;
const ids = read(join(baseline, "stage/secondary.json"));
const head = bones["頭"];
const offsets = new Map(ids.map((id, j) => [skeleton.bones[id], j * 7]));
const hair = g.groups[18]; // Cyrene PMX material 髪
const vertices = [...new Set(g.index.array.slice(hair.start, hair.start + hair.count))];
const affected = new Set();
const sections = { frontAndSides: [], rear: [] };
for (const v of vertices) {
  let rear = false, animated = false;
  for (let j = 4 * v; j < 4 * v + 4; ++j) {
    if (!g.attributes.skinWeight.array[j]) continue;
    let b = skeleton.bones[g.attributes.skinIndex.array[j]];
    while (b !== head) {
      assert(offsets.has(b), "Unexpected hair parent " + b.name);
      affected.add(b);
      if (/^(左後髪|中后髪|右後髪)1-1$/.test(b.name)) rear = true;
      animated = true;
      b = b.parent;
    }
  }
  if (animated) sections[rear ? "rear" : "frontAndSides"].push(v);
}
const groups = Object.fromEntries(Object.keys(sections).map(key => [key, []]));
for (const bone of affected) {
  let rootBone = bone;
  while (rootBone.parent !== head) rootBone = rootBone.parent;
  groups[/^(左後髪|中后髪|右後髪)1-1$/.test(rootBone.name) ? "rear" : "frontAndSides"].push(bone);
}
const angle = (a, b) => a.angleTo(b) * 180 / Math.PI;
const distance = (a, b, j) => Math.hypot(a[j] - b[j], a[j + 1] - b[j + 1], a[j + 2] - b[j + 2]);

function turns(data, bone, count, flaggedFrames) {
  const q = new Quaternion(), prev = new Quaternion(), older = new Quaternion();
  let max = 0, at = 0, jumps = 0, returns = 0, last = 0, at98;
  for (let f = 0; f < count; f++) {
    q.fromArray(data, f * ids.length * 7 + offsets.get(bone) + 3).normalize();
    const delta = f ? angle(q, prev) : 0;
    if (delta > max) { max = delta; at = f; }
    if (delta > 40) {
      jumps++;
      flaggedFrames?.add(f);
    }
    if (delta > 40 && last > 40 && angle(q, older) < 20) returns++;
    if (f === 98) at98 = delta;
    older.copy(prev); prev.copy(q); last = delta;
  }
  return { name: bone.name, jumps, returns, max, at, at98 };
}

function inspect(cache) {
  const path = join(cache, "stage");
  assert.deepEqual(read(join(path, "secondary.json")), ids);
  const buf = readFileSync(join(root, path, "secondary.bin"));
  const stride = ids.length * 7;
  assert.equal(buf.byteLength % (stride * 4), 0);
  assert(buf.byteLength >= frames * stride * 4);
  const data = new Float32Array(buf.buffer, buf.byteOffset, frames * stride);
  assert(data.every(Number.isFinite));
  const summary = {};
  const flags = new Set();
  const sides = groups.frontAndSides.filter(b => /侧长髪1$/.test(b.name));
  assert.equal(sides.length, 2);
  const locks = sides.map(b => turns(data, b, frames, flags));
  const sorted = [...flags].sort((a,b) => a-b);
  summary.sideLocks = {
    locks, first: sorted[0] ?? null,
    first105: sorted.filter(f => f < 105).length,
    firstFiveSeconds: sorted.filter(f => f < 5 * fps).length,
    anyJumpFrames: sorted.length,
    byThird: [0, 1, 2].map(i => sorted.filter(f =>
      f >= i * Math.floor(frames / 3) && (i === 2 || f < (i+1) * Math.floor(frames / 3))).length),
  };
  for (const [key, list] of Object.entries(groups)) {
    const jumpFrames = new Set();
    const angles = list.map(b => turns(data, b, frames, jumpFrames));
    const v = sections[key];
    const arrays = Array.from({ length: 3 }, () => new Float64Array(3 * v.length));
    const point = new Vector3();
    const excursions = [];
    // All material-18 influences descend from the head. Leaving it in its
    // bind pose removes intentional head turns, steps and camera movement.
    for (let f = 0; f < frames; f++) {
      for (const bone of list) {
        const start = f * ids.length * 7 + offsets.get(bone);
        bone.position.fromArray(data, start);
        bone.quaternion.fromArray(data, start + 3).normalize();
      }
      head.updateMatrixWorld(true);
      const now = arrays[f % 3], before = arrays[(f + 1) % 3], mid = arrays[(f + 2) % 3];
      let peak = 0, vertex = null;
      for (let k = 0; k < v.length; k++) {
        const j = 3 * k;
        mesh.getVertexPosition(v[k], point).toArray(now, j);
        if (f < 2) continue;
        // A point jumps out and returns. Discount smooth one-way travel.
        const spike = Math.min(distance(now, mid, j), distance(mid, before, j)) - distance(now, before, j);
        if (spike > peak) { peak = spike; vertex = v[k]; }
      }
      if (f >= 2) excursions.push({ frame: f - 1, peak, vertex });
    }
    const worst = [...excursions].sort((a, b) => b.peak - a.peak);
    const first = excursions.filter(e => e.frame < 104);
    summary[key] = {
      bones: list.length, vertices: v.length,
      anyJumpFrames: jumpFrames.size,
      firstJumpFrames: [...jumpFrames].sort((a, b) => a - b).slice(0, 12),
      jumps: angles.reduce((a, b) => a + b.jumps, 0),
      returns: angles.reduce((a, b) => a + b.returns, 0),
      vertexSpikeFrames: excursions.filter(e => e.peak > .25).length,
      first105: { sides: list.filter(b => /侧长髪1$/.test(b.name)).map(b => turns(data, b, 105)),
        vertexSpikeFrames: first.filter(e => e.peak > .25).length },
      worst: worst.slice(0, 12), angles,
    };
  }
  return summary;
}

const report = { frames, fps, limits: { jumpDegrees: 40, returnDegrees: 20, vertexSpikeUnits: .25 },
  original: inspect(baseline), trial: inspect(trial), directories: { baseline, trial } };
writeFileSync(join(root, trial, "hair-check.json"), JSON.stringify(report, null, 2));
for (const version of ["original", "trial"]) {
  console.log(version, report[version].sideLocks);
  for (const key of Object.keys(groups)) {
    const { angles, worst, ...summary } = report[version][key];
    console.log(version, key, JSON.stringify({ ...summary, worst: worst.slice(0, 3) }));
  }
}
