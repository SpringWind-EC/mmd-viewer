import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Bones } from "./RigCalibration";

// Shlomy Reshef's desk-break mannequin (MIT, see public/models/mannequin).
// The GLB has rigid segments, Y up, arms down. Fit them once in the PMX
// bind pose, even if playback has already started when the download finishes.
function rest(skeleton: THREE.Skeleton, name: string) {
  const index = skeleton.bones.findIndex((bone) => bone.name === name);
  if (index < 0) throw new Error(`Missing mannequin attachment: ${name}`);
  const position = new THREE.Vector3().setFromMatrixPosition(skeleton.boneInverses[index].clone().invert());
  return { index, position };
}

function fitParts(source: THREE.Skeleton, target: THREE.Skeleton) {
  const maps = new Map<string, (point: THREE.Vector3) => { index: number; next?: number; weight?: number }>();
  const down = new THREE.Vector3(0, -1, 0);

  function segment(name: string, start: string, end: string, sourceEnd: string, width: number) {
    const joint = rest(target, start);
    const axis = rest(target, end).position.sub(joint.position);
    const length = rest(source, name).position.distanceTo(rest(source, sourceEnd).position);
    const scale = new THREE.Vector3(width, axis.length() / length, width);
    const rotation = new THREE.Quaternion().setFromUnitVectors(down, axis.normalize());
    maps.set(name, (point) => {
      point.multiply(scale).applyQuaternion(rotation).add(joint.position);
      return joint;
    });
  }

  for (const [suffix, side] of [["L", "左"], ["R", "右"]]) {
    segment("arm" + suffix, side + "腕", side + "ひじ", "elbow" + suffix, 10);
    segment("elbow" + suffix, side + "ひじ", side + "手首", "hand" + suffix, 10);
    // The D chain includes the result of the PMX leg IK and grants.
    segment("leg" + suffix, side + "足D", side + "ひざD", "knee" + suffix, 11);
    segment("knee" + suffix, side + "ひざD", side + "足首D", "foot" + suffix, 11);

    const wrist = rest(target, side + "手首");
    const palm = rest(target, side + "中指３").position.sub(wrist.position);
    const turn = new THREE.Quaternion().setFromUnitVectors(down, palm.normalize());
    maps.set("hand" + suffix, (point) => {
      point.multiplyScalar(11).applyQuaternion(turn).add(wrist.position);
      return wrist;
    });

    const ankle = rest(target, side + "足首D");
    const toe = rest(target, side + "足先EX");
    maps.set("foot" + suffix, (point) => {
      // This model's sole is 8 cm below its ankle. Match the MMD floor at Y=0.
      point.set(point.x * 11, point.y * ankle.position.y / 0.08, point.z * 12).add(ankle.position);
      return { index: ankle.index, next: toe.index,
        weight: THREE.MathUtils.smoothstep(point.z, toe.position.z - 0.4, toe.position.z + 0.4) };
    });
  }

  const pelvis = rest(target, Bones.lowerBody);
  const waist = rest(target, Bones.upperBody);
  const neck = rest(target, Bones.neck);
  const head = rest(target, Bones.head);
  const ribs = rest(target, Bones.upperBody1);
  const chest = rest(target, Bones.upperBody2);
  const spine = neck.position.clone().sub(waist.position);
  const spineLength = rest(source, "neck").position.y - rest(source, "spine").position.y;
  maps.set("hips", (point) => {
    point.multiplyScalar(10).add(pelvis.position);
    point.y -= 1;
    return pelvis;
  });
  maps.set("spine", (point) => {
    const t = point.y / spineLength;
    point.multiplyScalar(8.5);
    point.y = 0;
    point.add(waist.position).addScaledVector(spine, t);
    const [lower, upper] = point.y < ribs.position.y ? [waist, ribs] : [ribs, chest];
    return { index: lower.index, next: upper.index,
      weight: THREE.MathUtils.smoothstep(point.y, lower.position.y, upper.position.y) };
  });
  maps.set("neck", (point) => {
    // The source combines head and neck. Give the egg-shaped head its own pivot.
    if (point.y > 0.05) {
      point.multiplyScalar(10).add(head.position);
      point.y -= 0.9;
      return head;
    }
    point.multiplyScalar(10).add(neck.position);
    return neck;
  });
  return maps;
}

export function bindMannequin(scene: THREE.Group, model: THREE.SkinnedMesh) {
  const display = new THREE.Group();
  display.name = "Motion mannequin";
  display.position.copy(model.position);
  const white = new THREE.Color(0xf6f3e9);
  const left = new THREE.Color(0x16ceec);
  const right = new THREE.Color(0xff7939);
  const middle = new THREE.Color(0x61798e);
  const face = new THREE.Color(0x203845);

  scene.traverse((part) => {
    if (!(part instanceof THREE.SkinnedMesh)) return;
    const material = part.material as THREE.MeshStandardMaterial;
    const joints = material.name === "wood_joint";
    if (!joints && material.name !== "wood") return; // Skip the GLB's exercise prop.
    const transforms = fitParts(part.skeleton, model.skeleton);
    const geometry = part.geometry.clone();
    const { position, skinIndex, skinWeight } = geometry.attributes;
    const colors = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
    const indices = new THREE.Uint16BufferAttribute(new Uint16Array(position.count * 4), 4);
    const point = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      const id = skinIndex.getX(i);
      const name = part.skeleton.bones[id].name;
      const fit = transforms.get(name);
      if (!fit) throw new Error(`Unmapped mannequin part: ${name}`);
      point.fromBufferAttribute(position, i).applyMatrix4(part.skeleton.boneInverses[id]);
      const side = name.endsWith("L") ? left : name.endsWith("R") ? right : middle;
      const isFace = name === "neck" && point.z > 0.08 && Math.abs(point.x) < 0.042 && Math.abs(point.y - 0.18) < 0.023;
      const handMark = name.startsWith("hand") && point.z > 0.01;
      const color = isFace ? face : joints || handMark ? side : white;
      colors.setXYZ(i, color.r, color.g, color.b);
      const { index, next = 0, weight = 0 } = fit(point);
      indices.setXY(i, index, next);
      skinWeight.setXYZW(i, 1 - weight, weight, 0, 0);
      position.setXYZ(i, point.x, point.y, point.z);
    }
    geometry.setAttribute("skinIndex", indices);
    geometry.setAttribute("color", colors);
    geometry.computeVertexNormals();
    const skin = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.76,
    }));
    skin.name = material.name;
    skin.frustumCulled = false;
    // An explicit bind matrix prevents Three.js from rewriting the PMX rest pose.
    skin.bind(model.skeleton, model.bindMatrix);
    display.add(skin);
  });
  if (display.children.length !== 2) throw new Error("Incomplete mannequin geometry.");
  const grid = new THREE.GridHelper(40, 20, 0x729598, 0x547574);
  grid.position.y = 0.01;
  grid.material.transparent = true;
  grid.material.opacity = 0.42;
  display.add(grid);
  return display;
}

export function disposeMannequin(group: THREE.Group) {
  group.removeFromParent();
  group.traverse((part) => {
    if (part instanceof THREE.GridHelper) {
      part.dispose();
      return;
    }
    if (!(part instanceof THREE.SkinnedMesh)) return;
    part.geometry.dispose();
    part.material.map?.dispose();
    part.material.dispose();
  });
}

export async function loadMannequin(model: THREE.SkinnedMesh) {
  const { scene } = await new GLTFLoader().loadAsync("/models/mannequin/mannequin.glb");
  try {
    return bindMannequin(scene, model);
  } finally {
    disposeMannequin(scene);
  }
}
