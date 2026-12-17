import { MathUtils, Quaternion, Vector3 } from "three";
import { feet, type BodyCalibration, type Foot } from "./BodyCalibration";
import { Bones } from "./RigCalibration";

export type Controller = { rotation: Quaternion; position: Vector3 };
export type Pose = (name: string) => Controller;
type Leg = NonNullable<BodyCalibration>["legs"][Foot];
export type Plant = { rotation: Quaternion; pivot?: "heel" | "toe" };
const xAxis = new Vector3(1, 0, 0);
const origin = (v: number[]) => new Vector3().fromArray(v);

// The PMX toe is already parented to the foot target. Rotating that parent
// aligns both the ankle and the toe chain, translating it moves both once.
function setFoot(pose: Pose, leg: Leg, plant: Plant) {
  const s = leg.side,
    ik = pose(s + "足ＩＫ"),
    turn = plant.rotation;
  pose(s + "つま先ＩＫ").position.setScalar(0);
  ik.rotation.copy(turn);
  if (plant.pivot) {
    const anchor = origin(leg[plant.pivot]);
    ik.position.add(anchor).sub(anchor.clone().applyQuaternion(turn));
  }
  if (Math.abs(turn.x) + Math.abs(turn.z) > 1e-7) {
    const p = new Vector3();
    let low = Infinity;
    for (const v of leg.envelope) low = Math.min(low, p.fromArray(v).applyQuaternion(turn).y);
    ik.position.y = Math.max(ik.position.y, leg.soleHeight - low - leg.ankleHeight);
  }
  return origin(leg.ankle).add(ik.position);
}

// Solve the actual hinge, including the bind-pose bend and any small lateral
// offset. A shortest swing aligns the folded chain with the hip-to-foot ray.
// Its twist follows the foot heading without deriving a pole from prior frames.
function hingeGeometry(leg: Leg) {
  const a = origin(leg.upper),
    b = origin(leg.lower);
  const radius = Math.hypot(a.y, a.z) * Math.hypot(b.y, b.z);
  const bias = Math.atan2(a.y * b.z - a.z * b.y, a.y * b.y + a.z * b.z);
  const fixed = a.lengthSq() + b.lengthSq() + 2 * a.x * b.x;
  const distance = (angle: number) => Math.sqrt(fixed + 2 * radius * Math.cos(angle + bias));
  return { a, b, bias, radius, fixed, distance };
}

export function createLegSolver(body: NonNullable<BodyCalibration>, softKnees: boolean) {
  const legs = feet.map((side) => {
    const leg = body.legs[side];
    return { leg, ...hingeGeometry(leg) };
  });
  const waist = origin(body.waist),
    pelvis = origin(body.pelvis);
  return (pose: Pose, plants: Record<Foot, Plant>, softness = Number(softKnees)) => {
    const center = pose(Bones.center).position,
      hipTurn = pose(Bones.lowerBody).rotation;
    const waistTurn = pose(Bones.waist).rotation;
    // PMX's waist-cancellation grant cancels the waist rotation on each thigh,
    // but the waist still rotates the hip origin about its own pivot.
    const constraints = legs.map((chain) => {
      const { leg, distance } = chain;
      const hip = origin(leg.hip)
        .sub(pelvis)
        .applyQuaternion(hipTurn)
        .add(pelvis)
        .sub(waist)
        .applyQuaternion(waistTurn)
        .add(waist);
      const target = setFoot(pose, leg, plants[leg.side]);
      const ray = target.sub(hip).sub(center);
      const horizontal = ray.x ** 2 + ray.z ** 2;
      const extension = distance(leg.min);
      const flexion = distance(leg.max);
      if (horizontal > extension ** 2) throw Error("Foot target exceeds horizontal leg reach.");
      return {
        chain,
        ray,
        ceiling: ray.y + Math.sqrt(extension ** 2 - horizontal),
        floor: ray.y + Math.sqrt(Math.max(0, flexion ** 2 - horizontal)),
      };
    });
    const ceiling = Math.min(...constraints.map((c) => c.ceiling));
    const floor = Math.max(...constraints.map((c) => c.floor));
    if (floor > ceiling) throw Error("The requested stance cannot satisfy both leg limits.");
    // Smooth minimum of both reach ceilings and the requested height. A
    // small flexion reserve prevents a sudden switch of the limiting leg.
    // Subtract the minimum first to avoid overflow for large displacements.
    const band = body.height * MathUtils.lerp(0.00008, 0.0018, softness);
    const base = Math.min(0, ceiling);
    const drop =
      base -
      band *
        Math.log(
          Math.exp(base / band) +
            constraints.reduce((sum, c) => sum + Math.exp((base - c.ceiling) / band), 0),
        );
    const correction = Math.max(floor, drop);
    center.y += correction;
    for (const { chain, ray } of constraints) {
      const { leg, a, b, fixed, radius, bias } = chain;
      ray.y -= correction;
      const s = leg.side;
      const angle = MathUtils.clamp(
        Math.acos(MathUtils.clamp((ray.lengthSq() - fixed) / (2 * radius), -1, 1)) - bias,
        leg.min,
        leg.max,
      );
      const knee = pose(s + "ひざ").rotation.setFromAxisAngle(xAxis, angle);
      const facing = plants[s].rotation;
      const yaw = new Quaternion(0, facing.y, 0, facing.w).normalize();
      const pole = hipTurn.clone().slerp(yaw, 0.68);
      const folded = b.clone().applyQuaternion(knee).add(a).applyQuaternion(pole);
      const thigh = pose(s + "足")
        .rotation.setFromUnitVectors(folded.normalize(), ray.normalize())
        .multiply(pole);
      pose(s + "足首")
        .rotation.copy(thigh)
        .multiply(knee)
        .invert()
        .multiply(facing);
      thigh.premultiply(hipTurn.clone().invert());
    }
    return correction;
  };
}
