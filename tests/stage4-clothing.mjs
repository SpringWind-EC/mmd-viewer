import { makeRig } from "./helpers/motion-rig.mjs";
import { MeshBVH } from "three-mesh-bvh";
import * as T from "three";
import assert from "node:assert/strict";
import fs from "node:fs";
const root = process.argv.includes("--stage5") ? "test-results/stage5/" : "test-results/stage4/",
  read = (n) => JSON.parse(fs.readFileSync(root + n + ".json")),
  rig = makeRig(),
  report = {};

const { mesh } = rig;
const geo = mesh.geometry;
const handNames = mesh.skeleton.bones.map((b) => b.name);
const vec = new T.Vector3(),
  identity = new T.Matrix4();
function part(materials, keep) {
  const ids = [],
    lookup = new Map(),
    indices = [];
  for (const m of materials) {
    const g = geo.groups[m];
    for (let i = g.start; i < g.start + g.count; i += 3) {
      const vertices = [0, 1, 2].map((j) => geo.index.getX(i + j));
      if (!vertices.every((v) => keep(handNames[geo.attributes.skinIndex.getX(v)]))) continue;
      for (const v of vertices) {
        if (!lookup.has(v)) {
          lookup.set(v, ids.length);
          ids.push(v);
        }
        indices.push(lookup.get(v));
      }
    }
  }
  assert.ok(ids.length > 0);
  const g = new T.BufferGeometry(),
    pos = new T.Float32BufferAttribute(new Float32Array(ids.length * 3), 3);
  g.setAttribute("position", pos);
  g.setIndex(indices);
  function update() {
    for (const [i, id] of ids.entries()) {
      mesh.getVertexPosition(id, vec);
      pos.setXYZ(i, vec.x, vec.y, vec.z);
    }
    if (g.boundsTree) g.boundsTree.refit();
    else g.boundsTree = new MeshBVH(g);
    g.computeBoundingBox();
  }
  return { g, update, count: indices.length / 3 };
}
const hands = ["右", "左"].map((s) => part([11, 15], (n) => n.startsWith(s) && /手首|指/.test(n)));
const skirt = part([16, 19, 21, 23, 24], () => true);
report.triangles = [...hands, skirt].map((o) => o.count);
report.cases = {};
for (const id of Object.keys(read("programs"))) {
  const cases = (report.cases[id] = {});
  for (const v of ["solved"]) {
    const m = rig.load(read(v + "/" + id + ".compiled"));
    const hits = (cases[v] = [[], []]);
    for (let i = 0; i <= Math.floor(m.duration * 30); i++) {
      rig.sample(i / 30, false);
      skirt.update();
      for (const [j, h] of hands.entries()) {
        h.update();
        if (skirt.g.boundsTree.intersectsGeometry(h.g, identity)) hits[j].push(i);
      }
    }
  }
  console.log(id, ...Object.values(cases).map((a) => a.map((x) => x.length)));
  fs.writeFileSync(root + "clothing.json", JSON.stringify(report));
}
