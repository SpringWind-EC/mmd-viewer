import { Quaternion, Vector3 } from "three";

// The short train has two opposing cross-braces at each level. They act
// between distant, mirrored bodies with different joint axes. Keep each
// panel's waist anchor and lengthwise joints, and the long train's seams.
export function cyreneConstraints(bodies, joints) {
  const anchored = new Set(), removedBraces = [];
  const constraints = joints.filter(joint => {
    const a = bodies[joint.rigidBodyIndex1], b = bodies[joint.rigidBodyIndex2];
    if (a.type === 0 && b.type === 2 && fixedPivot(joint)) anchored.add(joint.rigidBodyIndex2);
    if (/^左後紗1-\d+$/.test(a.name) && b.name === "右" + a.name.slice(1)) {
      removedBraces.push(joint.name);
      return false;
    }
    return true;
  });
  return { constraints, anchored, removedBraces };
}

function fixedPivot(joint) {
  return joint.translationLimitation1.every(v => v === 0) &&
    joint.translationLimitation2.every(v => v === 0);
}

export function configureCyreneSolver(physics) {
  // Three's MMD helper sets STOP_ERP to 0.475 on every axis. A smaller
  // correction per substep damps hard contacts at the six-step bake rate.
  const iterations = 12, stopErp = 0.25;
  physics.world.getSolverInfo().set_m_numIterations(iterations);
  for (const { constraint } of physics.constraints) {
    for (let axis = 0; axis < 6; ++axis) constraint.setParam(2, stopErp, axis);
  }
  return { iterations, stopErp };
}

// The cached poses are local to the animated skeleton. Filter only their
// secondary motion, in both directions in time, so the dance stays in sync.
// This binomial window has zero response to alternating frame-to-frame noise.
const weights = [1, 10, 45, 120, 210, 252, 210, 120, 45, 10, 1];
const radius = (weights.length - 1) / 2;

export function finishSecondary(mesh, ids, data) {
  const { rigidBodies, constraints } = mesh.geometry.userData.MMD;
  const stride = ids.length * 7, frames = data.length / stride;
  if (!Number.isInteger(frames) || !frames) throw Error("Invalid secondary cache dimensions");
  const track = new Float64Array(frames * 4);
  const q = new Quaternion(), identity = new Quaternion();
  const xyz = new Vector3(), offset = new Vector3();
  const sum = new Float64Array(4);
  for (const [slot, id] of ids.entries()) {
    const bone = mesh.skeleton.bones[id];
    const body = rigidBodies.findIndex(b => b.boneIndex === id && b.type !== 0);
    if (body < 0) throw Error("Expected a simulated PMX bone at index " + id);
    // Cyrene lists each lengthwise joint before any transverse constraints.
    const joint = constraints.find(j => j.rigidBodyIndex2 === body && fixedPivot(j));
    if (!joint) throw Error("Missing fixed pivot for " + bone.name);
    const sameParent = mesh.skeleton.bones[rigidBodies[joint.rigidBodyIndex1].boneIndex] === bone.parent;
    // Bound extreme contact errors using the authored angular range. A
    // helper on a different parent (e.g. a sleeve) has a different rest frame.
    const cone = Math.hypot(...joint.rotationLimitation1.map((v, i) =>
      Math.max(Math.abs(v), Math.abs(joint.rotationLimitation2[i]))));
    offset.setFromMatrixPosition(bone.matrixWorld).sub(new Vector3(...joint.position));
    const rotateOffset = rigidBodies[body].type === 1 && sameParent;
    for (let f = 0; f < frames; ++f) {
      const start = stride * f + 7 * slot;
      q.fromArray(data, start + 3).normalize();
      const angle = identity.angleTo(q);
      if (sameParent && angle > cone) q.slerp(identity, 1 - cone / angle);
      // Choose the hemisphere of the bind pose. q and -q represent the
      // same rotation and must never cancel in the centered average.
      if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      q.toArray(track, f * 4);
    }
    for (let f = 0; f < frames; ++f) {
      sum.fill(0);
      for (let j = 0; j < weights.length; ++j) {
        const i = 4 * Math.max(0, Math.min(frames - 1, f + j - radius));
        for (let k = 0; k < 4; ++k) sum[k] += weights[j] * track[i + k];
      }
      const start = stride * f + 7 * slot;
      q.fromArray(sum).normalize().toArray(data, start + 3);
      // Keep type 2 at its animated origin. For a type 1 link, rotate the
      // bind offset about the PMX pivot. Do not carry solver stretch through
      // a chain, especially when a hand sweeps across the face.
      if (rotateOffset) {
        xyz.copy(offset).applyQuaternion(q).sub(offset).add(bone.position).toArray(data, start);
      }
    }
  }
  return { weights, tracks: ids.length, frames };
}
