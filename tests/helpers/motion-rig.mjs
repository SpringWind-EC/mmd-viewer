import * as T from "three";
import { Parser } from "three/examples/jsm/libs/mmdparser.module.js";
import { MMDLoader } from "three/examples/jsm/loaders/MMDLoader.js";
import { MMDAnimationHelper } from "three/examples/jsm/animation/MMDAnimationHelper.js";
import { CCDIKSolver } from "three/examples/jsm/animation/CCDIKSolver.js";
import { readFileSync } from "node:fs";
import { MotionPlayer } from "../../src/engine/MotionPlayer.ts";
import { compileMotionPlan, compileMotionSequence } from "../../src/engine/MotionCompiler.ts";
import { rawVmdJsonToMotion } from "../../src/engine/RawVmdMotion.ts";

const binary = (file) => Uint8Array.from(readFileSync(file)).buffer;
export function readVmd(file) {
  return new Parser().parseVmd(binary(file), true).motions;
}

// Keep bracketing sparse keys. Evaluate missing observations with Three's
// native MMD Bezier interpolants, preserving exact authored frame samples.
export function passage(motions, first, last) {
  const edges = new Map(),
    frames = [];
  for (const key of motions) {
    const { frameNum: f, boneName: name } = key;
    if (f >= first && f <= last) frames.push(key);
    else {
      const id = name + (f < first ? "-" : "+");
      if (!edges.has(id) || (f < first ? edges.get(id).frameNum < f : edges.get(id).frameNum > f))
        edges.set(id, key);
    }
  }
  const motion = rawVmdJsonToMotion({
    boneFrames: [...frames, ...edges.values()].map((k) => ({ ...k, frame: k.frameNum - first })),
  });
  const counts = new Map();
  for (const k of frames) counts.set(k.boneName, (counts.get(k.boneName) ?? 0) + 1);
  const sparse = [...frames, ...edges.values()].filter((k) => counts.get(k.boneName) !== last - first + 1);
  const names = [...new Set(sparse.map((k) => k.boneName))];
  const skeleton = new T.Skeleton(names.map((name) => Object.assign(new T.Bone(), { name })));
  const clip = new MMDLoader().animationBuilder.buildSkeletalAnimation(
    {
      metadata: { motionCount: sparse.length },
      motions: sparse,
    },
    { skeleton },
  );
  const timeline = new Map(motion.keyframes.map((k) => [Math.round(k.time * 30), k]));
  motion.keyframes = Array.from(
    { length: last - first + 1 },
    (_, i) => timeline.get(i) ?? { time: i / 30, bones: {}, positions: {} },
  );
  for (const track of clip.tracks) {
    const name = track.name.split("[")[1].split("]")[0];
    const prop = track.name.endsWith(".position") ? "positions" : "bones";
    const evaluator = track.createInterpolant();
    for (const row of motion.keyframes) {
      if (!row[prop][name]) row[prop][name] = Array.from(evaluator.evaluate(first / 30 + row.time));
    }
  }
  motion.duration = (last - first) / 30;
  return motion;
}

export const sides = ["右", "左"];
export const joints = [
  "全ての親",
  "センター",
  "下半身",
  "上半身",
  "上半身1",
  "上半身2",
  "首",
  "頭",
  ...sides.flatMap((s) =>
    [
      "肩",
      "腕",
      "ひじ",
      "手首",
      "親指２",
      "人指３",
      "中指３",
      "薬指３",
      "小指３",
      "足D",
      "ひざD",
      "足首D",
      "足先EX",
      "足ＩＫ",
      "つま先ＩＫ",
    ].map((n) => s + n),
  ),
];

export function makeRig(file = "public/models/cyrene.pmx", transformBind) {
  const pmx = new Parser().parsePmx(binary(file), true);
  // Synthetic variants modify only the parsed in-memory bind geometry. Both
  // IK chains and skinning must see the same transformed skeleton.
  if (transformBind) {
    for (const item of [...pmx.bones, ...pmx.vertices]) item.position = transformBind(item.position);
  }
  const builder = new MMDLoader().meshBuilder;
  builder.materialBuilder.build = () => []; // no browser textures needed for skinning
  const mesh = builder.build(pmx, "");
  const data = mesh.geometry.userData.MMD,
    helper = new MMDAnimationHelper();
  const order = helper._sortBoneDataArray(data.bones.slice());
  const ik = new CCDIKSolver(mesh, data.iks),
    grants = helper.createGrantSolver(mesh);
  const player = new MotionPlayer(mesh);
  const bones = Object.fromEntries(mesh.skeleton.bones.map((b) => [b.name, b]));
  const shoes = { 右: new Set(), 左: new Set() };
  const g = mesh.geometry;
  g.computeBoundingBox();
  for (const group of g.groups) {
    if (!/鞋|shoe/i.test(pmx.materials[group.materialIndex].name)) continue;
    for (let i = group.start; i < group.start + group.count; i++) {
      const v = g.index.getX(i);
      shoes[g.attributes.position.getX(v) < 0 ? "右" : "左"].add(v);
    }
  }
  // Ignore long dress trains and floating accessories in stature.
  const head = mesh.skeleton.bones.indexOf(bones["頭"]);
  let height = 0;
  for (let i = 0; i < g.attributes.position.count; i++)
    if (g.attributes.skinIndex.getX(i) === head) height = Math.max(height, g.attributes.position.getY(i));
  // Reduce the support surface to its lower envelope in the bind pose.
  const probes = {};
  for (const s of sides) {
    if (!shoes[s].size) throw Error("Identify shoe material for this rig");
    const bins = new Map();
    for (const v of shoes[s]) {
      const p = new T.Vector3().fromBufferAttribute(g.attributes.position, v);
      const id = [p.x, p.z].map((x) => Math.round(x * 14)).join(",");
      if (!bins.has(id) || bins.get(id).p.y > p.y) bins.set(id, { v, p });
    }
    probes[s] = [...bins.values()];
  }
  function load(program) {
    player.resetToRestPose();
    const motion = program.keyframes
      ? program
      : program.segments
        ? compileMotionSequence(program, mesh)
        : compileMotionPlan(program, mesh);
    player.loadMotion(motion);
    return motion;
  }
  function sample(t, full = true) {
    player.update(t);
    helper._animatePMXMesh(mesh, order, ik, grants);
    mesh.updateMatrixWorld(true);
    const p = {},
      q = {},
      sole = {};
    const vec = new T.Vector3(),
      rot = new T.Quaternion();
    for (const n of joints) {
      bones[n].matrixWorld.decompose(vec, rot, new T.Vector3());
      p[n] = vec.toArray();
      q[n] = rot.normalize().toArray();
    }
    for (const s of sides) {
      const ankle = s + "足首D";
      const rest = new T.Vector3().setFromMatrixPosition(
        mesh.skeleton.boneInverses[mesh.skeleton.bones.indexOf(bones[ankle])].clone().invert(),
      );
      for (const end of ["heel", "toe"]) {
        const portion = probes[s].filter(({ p }) => (end === "heel" ? p.z < rest.z : p.z >= rest.z));
        const low = portion.reduce((a, b) => (a.p.y < b.p.y ? a : b));
        p[s + end] = mesh.getVertexPosition(low.v, vec).toArray();
      }
      let y = Infinity;
      if (full) for (const v of shoes[s]) y = Math.min(y, mesh.getVertexPosition(v, vec).y);
      else for (const { v } of probes[s]) y = Math.min(y, mesh.getVertexPosition(v, vec).y);
      sole[s] = y;
    }
    return { t, p, q, sole };
  }
  function run(program, hz = 30, full = true) {
    const { duration } = load(program);
    return Array.from({ length: Math.round(duration * hz) + 1 }, (_, i) => sample(i / hz, full));
  }
  return { mesh, player, bones, load, sample, run, height, shoes, probes };
}
