import assert from "node:assert/strict";
import { test } from "node:test";
import { Quaternion, Vector3 } from "three";
import { makeRig } from "./helpers/motion-rig.mjs";
import { cyreneConstraints, finishSecondary } from "./helpers/cyrene-physics.mjs";
import { floorY, isHem, settleHem } from "./helpers/hem-contact.mjs";

const { mesh, bones } = makeRig();
const { rigidBodies, constraints } = mesh.geometry.userData.MMD;
const bodyIndex = name => rigidBodies.findIndex(b => b.name === name);
const id = name => mesh.skeleton.bones.indexOf(bones[name]);

test("Cyrene keeps the structural joints, kinematic colliders and accessory anchors", () => {
  const before = structuredClone({ rigidBodies, constraints });
  const plan = cyreneConstraints(rigidBodies, constraints);
  assert.equal(plan.removedBraces.length, 14);
  assert.equal(plan.constraints.length, constraints.length - 14);
  assert.equal(plan.anchored.size, 52);
  for (const name of ["右侧长髪1", "中后髪1-1", "耳羽饰", "耳环1", "发饰枝1", "手环1-1", "颈花3-1"]) {
    assert(plan.anchored.has(bodyIndex(name)), name);
  }
  for (const [i, b] of rigidBodies.entries()) {
    if (!b.type) continue;
    const pivot = constraints.find(j => j.rigidBodyIndex2 === i);
    assert(plan.constraints.includes(pivot), b.name);
    if (plan.anchored.has(i)) {
      assert.equal(b.type, 2);
      assert.equal(rigidBodies[pivot.rigidBodyIndex1].type, 0);
    }
  }
  assert.deepEqual({ rigidBodies, constraints }, before);
});

function track(name, angles) {
  const data = new Float32Array(angles.length * 7);
  for (const [f, angle] of angles.entries()) {
    // Deliberately alternate equivalent quaternion signs and stretch the link.
    const sign = f % 2 ? -1 : 1;
    data.set([1, 2, 3, 0, 0, sign * Math.sin(angle / 2), sign * Math.cos(angle / 2)], 7 * f);
  }
  finishSecondary(mesh, [id(name)], data);
  return angles.map((_, f) => ({
    p: new Vector3().fromArray(data, f * 7),
    q: new Quaternion().fromArray(data, f * 7 + 3).normalize(),
  }));
}

test("a moving lock pivots at its joint without stretching, freezing or following quaternion sign changes", () => {
  const name = "左侧长髪2";
  const pivot = constraints.find(j => j.rigidBodyIndex2 === bodyIndex(name));
  const offset = bones[name].getWorldPosition(new Vector3()).sub(new Vector3(...pivot.position));
  const samples = track(name, Array.from({ length: 41 }, (_, i) => 0.15 * Math.sin(i * Math.PI / 20)));
  for (const { p, q } of samples) {
    const expected = offset.clone().applyQuaternion(q).sub(offset).add(bones[name].position);
    assert(p.distanceTo(expected) < 1e-6);
  }
  assert(samples[10].q.z > 0.06 && samples[30].q.z < -0.06);
  assert(Math.abs(samples[20].q.z) < 1e-6);
});

test("a one-frame contact impulse cannot flip an earring or detach a locked hair branch", () => {
  const impulse = Array.from({ length: 21 }, (_, i) => i === 10 ? Math.PI : 0);
  const earring = track("耳环2", impulse);
  const locked = track("中后髪2-1", impulse);
  for (const [i, sample] of earring.entries()) {
    assert(sample.q.angleTo(new Quaternion()) < 0.07);
    assert(sample.q.angleTo(earring[20 - i].q) < 1e-6);
    assert(locked[i].q.angleTo(new Quaternion()) < 1e-6);
    assert(locked[i].p.distanceTo(bones["中后髪2-1"].position) < 1e-6);
  }
  assert(earring[10].q.z > 0);
});

test("hem contact is continuous at the stage and excludes shoes and hair", () => {
  assert(isHem("衣後紗+") && isHem("衣++") && !isHem("鞋") && !isHem("髪"));
  const point = new Vector3(2, 1, 3);
  assert.deepEqual(settleHem(point), new Vector3(2, 1, 3));
  let last = 0;
  for (let i = 1; i <= 300; ++i) {
    settleHem(point.set(2, -i / 100, 3));
    assert(point.y >= floorY && point.y <= last && point.z <= 3);
    assert(last - point.y <= 0.01);
    last = point.y;
  }
});
