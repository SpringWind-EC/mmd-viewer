import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { MMDPhysics } from "three/examples/jsm/animation/MMDPhysics.js";
import { makeRig, passage, readVmd } from "./motion-rig.mjs";
import { motionFps, physicsDt, physicsHz, physicsSteps, qieqieOutput } from "./physics-timing.mjs";
import { cyreneConstraints, configureCyreneSolver } from "./cyrene-physics.mjs";
import { floorY } from "./hem-contact.mjs";

// Ammo's bundled UMD build needs a CommonJS environment under Node.
const require = createRequire(import.meta.url);
async function initBullet() {
  const file = require.resolve("three/examples/jsm/libs/ammo.wasm.js");
  const load = new Function("require", "__dirname", readFileSync(file, "utf8") + "\nreturn Ammo;");
  globalThis.Ammo = await load(require, dirname(file))({
    wasmBinary: readFileSync(file.replace(/\.js$/, ".wasm")),
  });
}

function addFloor(world, y) {
  const plane = new Ammo.btStaticPlaneShape(new Ammo.btVector3(0, 1, 0), y);
  const transform = new Ammo.btTransform();
  transform.setIdentity();
  const state = new Ammo.btDefaultMotionState(transform);
  const info = new Ammo.btRigidBodyConstructionInfo(0, state, plane, new Ammo.btVector3(0, 0, 0));
  info.set_m_friction(0.35);
  const floor = new Ammo.btRigidBody(info);
  world.addRigidBody(floor, -1, -1);
}

// Type 2 bodies drive the bone's rotation. Let the joint hold the simulated
// root in place instead of resetting its position after each Bullet step.
function bypassPositionCorrection(physics, matches) {
  const roots = [];
  for (const [index, body] of physics.bodies.entries()) {
    if (body.params.type !== 2 || !body.bone || !matches(body.bone, index)) continue;
    if (typeof body._setPositionFromBone !== "function") {
      throw Error("MMDPhysics no longer exposes the type 2 position correction");
    }
    // Instance override only. Keep the library, joints and collision filters intact.
    body._setPositionFromBone = () => {};
    roots.push({ index, name: body.bone.name });
  }
  if (!roots.length) throw Error("No matching type 2 roots found for position bypass");
  return roots;
}

const bypassHair = process.env.BYPASS_HAIR_POSITION === "1";
const bypassAccessories = process.env.BYPASS_ACCESSORY_POSITION === "1";
const legacy = bypassHair || bypassAccessories || process.env.DISABLE_UPPER_BODY ||
  process.env.LEGACY_PHYSICS === "1";

// A single chronological pass avoids restarting cloth and hair at render cuts.
async function bake(source, out, last, firstPose, model) {
  if (!Number.isInteger(last) || !Number.isInteger(firstPose) || firstPose < 0 || last < firstPose) {
    throw Error("Supply a valid inclusive last frame and starting pose index");
  }
  mkdirSync(out, { recursive: true });
  await initBullet();
  const rig = makeRig(model);
  const { bones } = rig.mesh.skeleton;
  const { rigidBodies, constraints } = rig.mesh.geometry.userData.MMD;
  // Keep the original collision mask against body colliders and the floor.
  // Collisions between the veil, train and hair can snag them during spins.
  const mask = rigidBodies.reduce((bits, body) =>
    body.type === 0 ? bits | (1 << body.groupIndex) : bits, 1 << 15);
  for (const body of rigidBodies) if (body.type) body.groupTarget &= mask;
  // Filter by the attached bone so auxiliary torso shapes are included,
  // without muting unrelated kinematic bodies in the same collision group.
  const disabledColliders = [];
  const excluded = process.env.DISABLE_UPPER_BODY;
  if (excluded) {
    if (!["torso", "all"].includes(excluded)) throw Error("Use torso or all for DISABLE_UPPER_BODY");
    for (const [index, body] of rigidBodies.entries()) {
      const bone = bones[body.boneIndex]?.name;
      const torso = /^上半身[12]?$/.test(bone);
      const otherUpper = /^(首|頭|[左右](肩|腕|ひじ|手首))$/.test(bone);
      if (body.type !== 0 || !(torso || (excluded === "all" && otherUpper))) continue;
      disabledColliders.push({ index, bone, name: body.name });
      body.groupTarget = 0;
    }
    if (!disabledColliders.length) throw Error("No upper-body colliders found");
  }
  const plan = !legacy && (!model || resolve(model) === resolve("public/models/cyrene.pmx"))
    ? cyreneConstraints(rigidBodies, constraints) : null;
  const physics = new MMDPhysics(rig.mesh, rigidBodies, plan?.constraints ?? constraints, {
    unitStep: physicsDt, maxStepNum: physicsSteps,
  });
  // Do this before warmup. Moving a constrained body back to the bone after
  // every solve injects energy into the next step, even with a stationary pose.
  const solver = plan && {
    ...configureCyreneSolver(physics),
    anchored: bypassPositionCorrection(physics, (_, index) => plan.anchored.has(index)),
    removedBraces: plan.removedBraces,
  };
  const bypassedHairRoots = bypassHair ? bypassPositionCorrection(physics,
    bone => bone.parent?.name === "頭" && /刘海|侧长?髪|翘髪/.test(bone.name)) : [];
  // Select the moving accessories by bone, leaving body and skirt physics alone.
  const bypassedAccessoryRoots = bypassAccessories ? bypassPositionCorrection(physics,
    bone => /^(?:[左右][上下]袖|[左右]?发饰|[左右][长短]头纱|手环|耳环|颈花)/.test(bone.name)) : [];
  addFloor(physics.world, floorY);
  const indices = [...new Set(rigidBodies.filter((r) => r.type && r.boneIndex >= 0).map((r) => r.boneIndex))];
  const motion = passage(readVmd(source), 0, last);
  rig.load(motion);
  rig.sample(firstPose / motionFps, false);
  physics.reset().warmup(40);
  const stride = 7 * indices.length;
  const data = new Float32Array(stride * (last + 1));
  const start = performance.now();
  let peak = 0, peakAt;
  for (let i = 0; i <= last; i++) {
    // Move kinematic anchors on each substep so fast turns do not teleport
    // them through the cloth. Hold the initial dance pose during lead-in.
    for (let k = physicsSteps - 1; k >= 0; k--) {
      rig.sample(Math.max(i - k / physicsSteps, firstPose) / motionFps, false);
      physics.update(physicsDt);
    }
    let offset = stride * i;
    for (const index of indices) {
      const bone = bones[index];
      const shift = bone.position.distanceTo(rig.player.restPosition[bone.name]);
      if (!Number.isFinite(shift) || shift > 10 || !(Math.abs(bone.quaternion.length() - 1) < 0.1)) {
        throw Error(`Invalid secondary transform at frame ${i}, ${bone.name}, shift ${shift}`);
      }
      if (shift > peak) {
        peak = shift;
        peakAt = [i, bone.name];
      }
      bone.position.toArray(data, offset);
      bone.quaternion.normalize().toArray(data, offset + 3);
      offset += 7;
    }
    if (i % 300 === 0 || i === 50 || i === last) {
      console.log({ i, seconds: (performance.now() - start) / 1000, peak, peakAt });
    }
  }
  // Frame-major local xyz + xyzw, in the order of PMX bone indices.
  writeFileSync(join(out, "secondary.json"), JSON.stringify(indices));
  writeFileSync(join(out, "secondary.bin"), data);
  writeFileSync(join(out, "timing.json"), JSON.stringify({
    motionFps, physicsHz, physicsSteps, frames: last + 1, firstPose,
    simulatedSteps: physicsSteps * (last + 1), collisionMask: mask, disabledColliders,
    bypassedHairRoots, bypassedAccessoryRoots,
    ...(solver && { solver }),
  }, null, 2));
}
const [
  source = "public/NoCommercial.vmd",
  out = `test-results/qieqie-full/${qieqieOutput}/bullet`,
  last = "5761",
  firstPose = "1",
  model,
] = process.argv.slice(2);
if ((legacy || model) && !process.argv[3]) {
  throw Error("Supply a separate output directory for the physics test");
}
await bake(source, out, Number(last), Number(firstPose), model);
