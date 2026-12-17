import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Parser } from "three/examples/jsm/libs/mmdparser.module.js";
import { bindMannequin, disposeMannequin } from "../src/engine/Mannequin.ts";

function asset(path) {
  const data = readFileSync(new URL("../public/models/" + path, import.meta.url));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
}

test("the fitted GLB follows the PMX joints without changing the animated rig", async () => {
  // Node has no bitmap decoder. Load the actual meshes and skip only the unused wood texture.
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
  const { scene } = await new GLTFLoader().parseAsync(asset("mannequin/mannequin.glb"), "");
  const pmx = new Parser().parsePmx(asset("cyrene.pmx"), true);
  const model = new THREE.SkinnedMesh();
  const bones = pmx.bones.map(({ name }) => Object.assign(new THREE.Bone(), { name }));
  pmx.bones.forEach(({ parentIndex, position }, i) => {
    const parent = parentIndex < 0 ? model : bones[parentIndex];
    parent.add(bones[i]);
    bones[i].position.fromArray(position);
    if (parentIndex >= 0) bones[i].position.sub(new THREE.Vector3(...pmx.bones[parentIndex].position));
  });
  model.bind(new THREE.Skeleton(bones));
  const inverses = model.skeleton.boneInverses.map((m) => m.clone());
  const elbow = model.skeleton.getBoneByName("右ひじ");
  elbow.rotation.x = 0.8;
  model.position.y = -10;
  model.updateMatrixWorld(true);
  const display = bindMannequin(scene, model);
  display.updateMatrixWorld(true);
  assert.deepEqual(model.skeleton.boneInverses, inverses);
  assert.equal(elbow.rotation.x, 0.8);
  assert.equal(display.getObjectByName("plastic"), undefined);
  for (const name of ["wood", "wood_joint"]) {
    const skin = display.getObjectByName(name);
    assert.equal(skin.skeleton, model.skeleton);
    const { skinIndex, skinWeight, position } = skin.geometry.attributes;
    const used = new Set();
    for (let i = 0; i < position.count; i++) {
      used.add(bones[skinIndex.getX(i)].name);
      assert.ok(Math.abs(skinWeight.getX(i) + skinWeight.getY(i) - 1) < 1e-6);
      assert.ok(Number.isFinite(skin.getVertexPosition(i, new THREE.Vector3()).length()));
    }
    for (const joint of ["左腕", "右ひじ", "左手首", "右足D", "左ひざD", "右足首D"]) {
      assert.ok(used.has(joint), joint);
    }
  }
  const joints = display.getObjectByName("wood_joint");
  const { skinIndex, position } = joints.geometry.attributes;
  for (const name of ["右ひじ", "左ひざD", "右足首D"]) {
    const joint = model.skeleton.getBoneByName(name);
    const bounds = new THREE.Box3();
    for (let i = 0; i < position.count; i++) {
      if (bones[skinIndex.getX(i)] === joint) {
        bounds.expandByPoint(joints.localToWorld(joints.getVertexPosition(i, new THREE.Vector3())));
      }
    }
    const actual = bounds.getCenter(new THREE.Vector3());
    assert.ok(actual.distanceTo(joint.getWorldPosition(new THREE.Vector3())) < 0.001, name);
  }
  disposeMannequin(display);
  disposeMannequin(scene);
});
