import { Quaternion, Vector3, type SkinnedMesh } from "three";
import { Bones, type PositionArray } from "./RigCalibration";

export const feet = ["右", "左"] as const;
export type Foot = (typeof feet)[number];
type Chain = {
  target: number;
  effector: number;
  iteration: number;
  links: { index: number; rotationMin?: Vector3; rotationMax?: Vector3; enabled?: boolean }[];
};
const cache = new WeakMap<SkinnedMesh, BodyCalibration>();
export type BodyCalibration = ReturnType<typeof measureBody>;

// Bind matrices are invariant under seeking and viewer placement. Serialize just
// the measurements, never the mesh or its current pose, into compiled tracks.
export function calibrateBody(mesh: SkinnedMesh) {
  if (!cache.has(mesh)) cache.set(mesh, measureBody(mesh));
  return cache.get(mesh);
}

function measureBody(mesh: SkinnedMesh) {
  const { bones, boneInverses } = mesh.skeleton;
  const chains: Chain[] = mesh.geometry.userData.MMD?.iks ?? [];
  const rest = new Map(bones.map((bone, i) => [bone.name, boneInverses[i].clone().invert()]));
  const point = (name: string) => new Vector3().setFromMatrixPosition(rest.get(name)!);
  const length = (a: string, b: string) => point(a).distanceTo(point(b));
  const { position, skinIndex } = mesh.geometry.attributes;
  if (
    !position ||
    !skinIndex ||
    !chains.length ||
    ![
      Bones.waist,
      Bones.lowerBody,
      Bones.upperBody,
      Bones.upperBody2,
      Bones.neck,
      Bones.head,
      ...feet.flatMap((s) =>
        ["腕", "ひじ", "手首", "足", "ひざ", "足首", "足ＩＫ", "つま先ＩＫ"].map((n) => s + n),
      ),
    ].every((n) => rest.has(n))
  )
    return;

  const skin = new Map<string, Vector3[]>();
  for (let i = 0; i < position.count; i++) {
    const name = bones[skinIndex.getX(i)]?.name;
    if (!name || !/足首|足先|つま先|^頭$/.test(name)) continue;
    if (!skin.has(name)) skin.set(name, []);
    skin.get(name)!.push(new Vector3().fromBufferAttribute(position, i));
  }
  const leg = (s: Foot) => {
    const hip = point(s + "足"),
      knee = point(s + "ひざ"),
      ankle = point(s + "足首");
    const ik = chains.find((c) => bones[c.target].name === s + "足ＩＫ");
    const toe = chains.find((c) => bones[c.target].name === s + "つま先ＩＫ");
    // Only initialize a compatible PMX X-hinge. Leave unfamiliar chains with
    // their native solver instead of assuming that their local axes match.
    if (
      !ik ||
      !toe ||
      bones[ik.effector].name !== s + "足首" ||
      ik.links.length !== 2 ||
      ik.links.some((l) => l.enabled === false) ||
      bones[ik.links[0].index].name !== s + "ひざ" ||
      bones[ik.links[1].index].name !== s + "足" ||
      bones[toe.target].parent !== bones[ik.target] ||
      ik.links.some(
        (l) => Math.abs(new Quaternion().setFromRotationMatrix(rest.get(bones[l.index].name)!).w) < 0.99999,
      ) ||
      ankle.distanceTo(point(s + "足ＩＫ")) > 0.001
    )
      return;
    const hinge = ik.links[0];
    const upper = knee.sub(hip),
      lower = ankle.clone().sub(point(s + "ひざ"));
    const thigh = upper.length(),
      shin = lower.length();
    if (!thigh || !shin || upper.y >= 0 || lower.y >= 0) return;
    const vertices = ["足首D", "足首", "足先EX", "つま先"]
      .flatMap((n) => skin.get(s + n) ?? [])
      .map((p) => p.clone().sub(ankle))
      .filter((p) => p.y < 0);
    if (!vertices.length) return;
    const bottom = Math.min(...vertices.map((p) => p.y));
    const sole = vertices.filter((p) => p.y < bottom + 0.025 * (thigh + shin));
    const low = (front: boolean) =>
      sole
        .filter((v) => (front ? v.z >= 0 : v.z < 0))
        .reduce((a, b) => (a.y < b.y ? a : b), new Vector3(0, 0, 0))
        .toArray();
    const span = (axis: "x" | "z") =>
      Math.max(...sole.map((p) => p[axis])) - Math.min(...sole.map((p) => p[axis]));
    // Lower envelope used for heel and toe rolls. Preserve extrema in each bin.
    const bins = new Map<string, Vector3>();
    for (const p of vertices) {
      const bin = [p.x, p.z].map((v) => Math.round((v * 140) / (thigh + shin))).join(",");
      if (!bins.has(bin) || bins.get(bin)!.y > p.y) bins.set(bin, p);
    }
    return {
      side: s,
      hip: hip.toArray(),
      ankle: ankle.toArray(),
      upper: upper.toArray(),
      lower: lower.toArray(),
      thigh,
      shin,
      ankleHeight: ankle.y,
      soleHeight: ankle.y + bottom,
      heel: low(false),
      toe: low(true),
      width: span("x"),
      footLength: span("z"),
      envelope: [...bins.values()].map((p) => p.toArray() as PositionArray),
      min: Math.max(0, hinge.rotationMin?.x ?? 0),
      max: Math.min(2.75, hinge.rotationMax?.x ?? Math.PI),
      iterations: [ik.iteration, toe.iteration],
      upperArm: length(s + "腕", s + "ひじ"),
      forearm: length(s + "ひじ", s + "手首"),
      hand: rest.has(s + "中指３") ? length(s + "手首", s + "中指３") : undefined,
    };
  };
  const right = leg("右"),
    left = leg("左");
  if (!right || !left) return;
  return {
    height: Math.max(point(Bones.head).y, ...(skin.get(Bones.head) ?? []).map((p) => p.y)),
    pelvis: point(Bones.lowerBody).toArray(),
    waist: point(Bones.waist).toArray(),
    spine: length(Bones.upperBody, Bones.neck),
    shoulderWidth: length("右腕", "左腕"),
    hipWidth: length("右足", "左足"),
    legs: { 右: right, 左: left },
  };
}
