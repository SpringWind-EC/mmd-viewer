import { Euler, MathUtils, Quaternion, Vector3, type SkinnedMesh } from "three";
import { calibrateBody, feet, type BodyCalibration, type Foot } from "./BodyCalibration";
import { createLegSolver, type Controller, type Plant, type Pose } from "./LegMechanics";
import type { MechanicsOptions, MotionOperator, MotionProgram } from "./MotionProgram";
import { Bones } from "./RigCalibration";

type Timed = MotionOperator & { startTime: number; endTime: number };
export type Mechanics = {
  body: NonNullable<BodyCalibration>;
  options: MechanicsOptions;
  ops: (Timed & { planted?: boolean })[];
  // Prefixes retain their own authorship and options. Raw splines still span joins.
  sections?: { end: number; count: number; options: MechanicsOptions; names: string[] }[];
};
type Swing = { s: Foot; a: number; b: number; lift: number; yaw?: number; held?: boolean };
const clamp = (v: number) => MathUtils.clamp(v, 0, 1);
function ease(t: number) {
  const u = clamp(t);
  return u * u * u * (10 + u * (-15 + 6 * u));
}
const phase = (t: number, a: number, b: number) => clamp((t - a) / Math.max(0.00001, b - a));
const side = (s: string): Foot => (s.startsWith("right") ? "右" : "左");
const sign = (s: Foot) => (s === "右" ? 1 : -1);
const up = new Vector3(0, 1, 0);
const yaw = (angle: number) => new Quaternion().setFromAxisAngle(up, angle);
const relevant =
  /^(place_body|place_foot|turn_body|pose_ankle|shift_weight|pose_arm|reach|pose_torso|pose_pelvis|move_effector)$/;

export function planMechanics(
  plan: MotionProgram,
  mesh: SkinnedMesh | undefined,
  timing: (op: MotionOperator) => { startTime: number; endTime: number },
): Mechanics | undefined {
  // Fitted paths already describe their own joint motion. Only use the
  // calibrated leg solve on paths authored as controller targets for IK.
  const solveTravel = plan.mechanics && plan.mechanics.solveTravel;
  if (
    !mesh ||
    plan.mechanics === false ||
    plan.loop ||
    !plan.operators.some((op) => relevant.test(op.type) || (plan.poseSpace && op.type === "oscillate") ||
      (solveTravel && op.type === "travel_path")) ||
    plan.operators.some(
      (op) =>
        op.type === "turn_path" ||
        (op.type === "travel_path" && !solveTravel) ||
        (op.type === "move_effector" && /knee/.test(op.region)),
    )
  )
    return;
  const body = calibrateBody(mesh);
  if (!body) return;
  const ops = plan.operators
    .map((o) => ({ ...o, ...timing(o), planted: (plan.mechanics || {}).planted }))
    .sort((a, b) => a.startTime - b.startTime);
  const options = plan.mechanics ?? {};
  if (options.planted && ops.some((o) =>
    (o.type === "place_foot" && Object.values(o.offset).some(Boolean)) ||
    (o.type === "travel_path" && o.target !== "center" && o.points.some(([, x, y, z]) => x || y || z))))
    throw Error(
      "A planted stance cannot include foot translation. Remove the placement or release the stance.",
    );
  // Normalize implicit yaw locally before joining, including a second relative turn.
  let last = 0;
  for (const op of ops)
    if (op.type === "turn_body") {
      op.from ??= last;
      last = op.yaw;
    }
  return { body, options, ops };
}

// Resolve an entire sequence in one time domain. Relative placements are
// already accumulated by the compiler, so read endpoints from its raw tracks.
export function joinMechanics(
  previous: Mechanics | undefined,
  next: Mechanics | undefined,
  start: number,
  names: string[],
  absoluteTargets: boolean,
): Mechanics | undefined {
  if (!next && !previous) return;
  // Even a wrist-only segment needs a boundary. Its newly authored wrist
  // must not suppress the procedural wrist during a preceding reach.
  if (!next && previous) next = { body: previous.body, options: previous.options, ops: [] };
  if (!next) return;
  // Keep unstyled legacy walking sequences on one support schedule so the
  // next step can load before a moving join. Isolation always gets a boundary.
  const linked = next.ops.length > 0 && next.options.phrasing?.linked && previous?.options.phrasing;
  const walking =
    !absoluteTargets &&
    previous &&
    !previous.sections &&
    [previous, next].every(
      (part) => !Object.keys(part.options).length && part.ops.some((op) => op.type === "place_foot"),
    );
  return {
    body: next.body,
    options: next.options,
    sections: linked
      ? previous?.sections
      : walking
        ? undefined
        : [
            ...(previous?.sections ?? []),
            {
              end: start,
              count: previous?.ops.length ?? 0,
              options: previous?.options ?? {},
              names,
            },
          ],
    ops: [
      ...(previous?.ops ?? []),
      ...next.ops.map((o) => ({ ...o, startTime: o.startTime + start, endTime: o.endTime + start })),
    ],
  };
}

type Read = (name: string, t: number) => Controller;
function schedule({ body, ops, options }: Mechanics, read: Read) {
  const swings: Swing[] = [];
  const height = (span: number, travel: number) =>
    body.hipWidth *
    (0.13 + 0.31 * (options.clearance ?? 0.6)) *
    (0.76 + 0.24 * clamp(travel / body.hipWidth)) *
    (0.72 + 0.28 * clamp(span / 0.7));
  for (const s of feet) {
    let open: Swing | undefined;
    for (const op of ops) {
      if (op.type !== "place_foot" || side(op.side) !== s || op.contact === "slide") continue;
      const a = op.startTime,
        b = op.endTime;
      const from = read(s + "足ＩＫ", a).position,
        to = read(s + "足ＩＫ", b).position;
      if (open) {
        open.b = b;
        open.held = to.y > 0.01;
        if (!open.held) open = undefined;
      } else if (to.y > 0.01 || from.y > 0.01) {
        const swing = { s, a, b, lift: 0, held: to.y > 0.01 };
        swings.push(swing);
        if (swing.held) open = swing;
      } else if (to.distanceTo(from) > 0.01) {
        // A request starting at rest at t=0 has no lead-in. Reserve part of
        // that interval for loading the support side, keeping the landing.
        const delay = options.phrasing
          ? (b - a) * (a === 0 ? 0.22 : 0.1) * (options.anticipation ?? 0.75)
          : a === 0
            ? (b - a) * 0.23 * (options.anticipation ?? 0.75)
            : 0;
        swings.push({ s, a: a + delay, b, lift: height(b - a, to.distanceTo(from)) });
      }
    }
  }
  let last = 0;
  for (const op of ops) {
    if (op.type !== "turn_body") continue;
    const delta = op.yaw - (op.from ?? last);
    last = op.yaw;
    if (!delta) continue;
    const a = op.startTime,
      span = op.endTime - a;
    if (op.planted && Math.abs(delta) > 40)
      throw Error("A large turn needs stepping room or an explicit foot pivot.");
    if (op.planted || swings.some((x) => x.a < op.endTime && (x.held || x.b > a))) continue;
    const pairs = Math.ceil(Math.abs(delta) / 95);
    const slot = span / (2 * pairs);
    const edge = options.phrasing ? 0.16 : 0.19;
    for (let i = 0; i < 2 * pairs; i++) {
      const s = (i % 2 === 0) === delta > 0 ? "右" : "左";
      swings.push({
        s,
        a: a + (i + edge) * slot,
        b: a + (i + (options.phrasing ? 0.89 : 0.83)) * slot,
        lift: height(slot * 0.64, body.hipWidth) * 0.72,
        yaw: -MathUtils.degToRad(delta / pairs),
      });
    }
  }
  return swings.sort((a, b) => a.a - b.a);
}

export function withMechanics(config: Mechanics, names: Set<string>, duration: number, read: Read) {
  if (!config.sections?.length) return solveSection(config, names, duration, read);
  const sections = [
    ...config.sections,
    { end: duration, count: config.ops.length, options: config.options, names: [...names] },
  ];
  // Each section can see earlier plants and turns but never future directives.
  // Fade newly claimed procedural channels into the authored pose before leg IK.
  const layers: ReturnType<typeof solveSection>[] = [];
  for (const [index, section] of sections.entries()) {
    const authored = new Set(section.names);
    const start = sections[index - 1]?.end ?? 0;
    const prior = layers.at(-1);
    const isolated = prior && sections[index - 1].count === section.count;
    const layer = isolated
      ? {
          names: authored,
          duration: section.end,
          swings: [] as Swing[],
          pelvisCorrection: () => prior.pelvisCorrection(start),
          softKnees: prior.softKnees,
          sample: (name: string, t: number) => {
            const base = prior.sample(name, start);
            const now = read(name, t),
              initial = read(name, start);
            base.position.add(now.position.sub(initial.position));
            base.rotation.multiply(initial.rotation.invert().multiply(now.rotation));
            return base;
          },
        }
      : solveSection(
          {
            body: config.body,
            options: section.options,
            ops: config.ops.slice(0, section.count),
          },
          authored,
          section.end,
          read,
          start,
          layers.at(-1),
        );
    layers.push(layer);
    for (const name of authored) names.add(name);
  }
  const layerAt = (t: number) => layers[sections.findIndex((s) => s.end >= Math.min(t, duration))];
  return {
    names,
    duration,
    swings: layers.flatMap((layer, i) => layer.swings.filter((x) => x.a >= (sections[i - 1]?.end ?? 0))),
    sample: (name: string, t: number) => layerAt(t).sample(name, t),
    pelvisCorrection: (t: number) => layerAt(t).pelvisCorrection(t),
  };
}

function solveSection(
  config: Mechanics,
  names: Set<string>,
  duration: number,
  read: Read,
  startTime = 0,
  prior?: { softKnees: boolean; sample: Read; pelvisCorrection: (t: number) => number },
) {
  const { body, ops, options } = config;
  if (!ops.length)
    return {
      names,
      duration,
      swings: [] as Swing[],
      sample: (n: string, t: number) => read(n, t),
      pelvisCorrection: (_t: number) => 0,
      softKnees: false,
    };
  const swings = schedule(config, read);
  const style = options.phrasing;
  const authored = new Set(names);
  const holds = ops.filter((o) => o.type === "hold");
  const before = (a: number) =>
    a -
    Math.max(style && a >= startTime ? startTime : 0, holds.findLast((o) => o.endTime <= a)?.endTime ?? 0);
  const after = (b: number) => (holds.find((o) => o.startTime >= b)?.startTime ?? duration) - b;
  const has = (type: string) => ops.some((op) => op.type === type);
  const balance = options.stillTorso ? 0 : (options.balance ?? 1);
  const coordination = options.stillTorso ? 0 : (options.coordination ?? 1);
  const anticipation = options.anticipation ?? 0.75;
  const follow = options.preciseStop ? 0 : (options.followThrough ?? 0.7);
  const relaxation = options.relaxation ?? 0.65;
  const softKnees =
    !options.stillTorso && (!!style || !!swings.length || has("place_body") || has("shift_weight"));
  const solve = createLegSolver(body, softKnees);
  const armOps = ops.filter(
    (op): op is Extract<Timed, { type: "reach" | "pose_arm" | "move_effector" }> =>
      op.type === "reach" ||
      op.type === "pose_arm" ||
      (op.type === "move_effector" && op.effector.endsWith("_hand")),
  );
  const turnOps = ops.filter((op) => op.type === "turn_body");
  const bodyExplicit = has("place_body") || has("shift_weight") ||
    ops.some(op => op.type === "travel_path" && op.target === "center");
  const torsoExplicit = has("pose_torso") || has("pose_spine") || has("pose_waist");
  const add = (name: string) => names.add(name);
  for (const n of [
    Bones.center,
    Bones.lowerBody,
    Bones.upperBody,
    Bones.upperBody1,
    Bones.upperBody2,
    Bones.neck,
    Bones.head,
  ])
    add(n);
  for (const s of feet) {
    for (const suffix of [
      "足",
      "ひざ",
      "足首",
      "足ＩＫ",
      "つま先ＩＫ",
      "足先EX",
      "腕",
      "ひじ",
      "肩",
      "手首",
      "手捩",
      "人指１",
      "中指１",
      "薬指１",
      "小指１",
    ])
      add(s + suffix);
  }
  let entry: Pose | undefined;
  function evaluate(t: number, blend = true) {
    const frame = new Map<string, Controller>();
    const pose: Pose = (n) => {
      if (!frame.has(n)) frame.set(n, read(n, t));
      return frame.get(n)!;
    };
    const rotate = (n: string, x: number, y: number, z: number) => {
      if (!authored.has(n)) pose(n).rotation.setFromEuler(new Euler(x, y, z));
    };
    const center = pose(Bones.center).position;
    const drop = Math.tanh(Math.max(0, -center.y) / body.hipWidth / 1.75);
    const plants: Record<Foot, Plant> = {
      右: { rotation: new Quaternion() },
      左: { rotation: new Quaternion() },
    };
    let support = 0,
      load = 0,
      stride = 0,
      lead = 0;
    for (const swing of swings) {
      const { a, b, s, lift } = swing,
        span = b - a;
      const p = phase(t, a, b);
      const prep = Math.min(before(a), span * 0.65, style ? 0.42 : 0.48) * Math.min(1, anticipation * 1.3);
      const settle = Math.min(after(b), span * 0.57, 0.52);
      const enter = ease(phase(t, a - prep, a + span * (style ? 0.4 : 0.23)));
      // With no time after touchdown the program ends in a loaded stance.
      // Do not rush through a complete transfer while the foot is in flight.
      const leave = swing.held
        ? 0
        : style
          ? ease(phase(t, b - span * 0.31, b + Math.min(settle, 0.4)))
          : ease(phase(t, b - span * 0.29, b + Math.max(settle, span * 0.25)));
      const weight = enter * (1 - leave);
      // Less lateral travel at high cadence. During double support, blend
      // towards the next stance rather than snapping back to the midpoint.
      support +=
        sign(s) * weight * (style ? 0.77 + 0.23 * clamp(span / 0.85) : 0.54 + 0.46 * clamp(span / 0.85));
      load += weight;
      const ik = pose(s + "足ＩＫ").position;
      if (lift && swing.yaw === undefined && t <= b) {
        const command = ops.find((o) => o.type === "place_foot" && side(o.side) === s && o.endTime === b);
        if (command && command.startTime < a && (!style || t >= command.startTime)) {
          const start = style ? command.startTime : 0;
          ik.copy(read(s + "足ＩＫ", start + (b - start) * p).position);
        }
      }
      if (lift && p > 0 && p < 1) {
        const arc = Math.sin(Math.PI * p) ** 3;
        ik.y += lift * arc;
        if (swing.yaw === undefined) ik.x -= sign(s) * lift * 0.16 * arc;
      }
      if (swing.yaw === undefined) {
        const dz = read(s + "足ＩＫ", b).position.z - read(s + "足ＩＫ", a).position.z;
        stride +=
          sign(s) * Math.tanh(dz / body.hipWidth) * Math.sin(Math.PI * phase(t, a - prep, b + settle)) ** 2;
      }
    }
    // Express world plants in the rotating root frame. A stationary pivot
    // moves neither ankle around the root nor its support point along the floor.
    // Turn about the midpoint of the incoming stance. Root translation keeps
    // that pivot fixed even after an earlier step or a relative continuation.
    const pivots = turnOps.map((op) => {
      const a = op.startTime,
        b = op.endTime;
      const pivot = new Vector3();
      for (const s of feet)
        pivot.addScaledVector(read(s + "足ＩＫ", a).position.add(new Vector3(...body.legs[s].ankle)), 0.5);
      pivot.y = 0;
      const start = read(Bones.allParent, a).rotation;
      const current = read(Bones.allParent, MathUtils.clamp(t, a, b)).rotation;
      if (op.planted || swings.some((x) => x.yaw !== undefined && x.a >= a && x.b <= b))
        pose(Bones.allParent)
          .position.add(pivot.clone().applyQuaternion(start))
          .sub(pivot.clone().applyQuaternion(current));
      return pivot;
    });
    for (const s of feet) {
      const leg = body.legs[s],
        ik = pose(s + "足ＩＫ").position;
      if (turnOps.length) {
        const base = new Vector3(...leg.ankle);
        const local = base.clone().add(ik);
        for (const [index, op] of turnOps.entries()) {
          const a = op.startTime,
            b = op.endTime;
          const steps = swings.filter((x) => x.s === s && x.yaw !== undefined && x.a >= a && x.b <= b);
          if (!steps.length && !op.planted) continue;
          const delta = read(Bones.allParent, a)
            .rotation.invert()
            .multiply(read(Bones.allParent, MathUtils.clamp(t, a, b)).rotation);
          const desired = steps.reduce((v, x) => v + x.yaw! * ease(phase(t, x.a, x.b)), 0);
          const relative = delta.invert().multiply(yaw(desired));
          local.sub(pivots[index]).applyQuaternion(relative).add(pivots[index]);
          plants[s].rotation.multiply(relative);
        }
        ik.copy(local.sub(base));
      }
      const ankle = ops.findLast(
        (op) => op.type === "pose_ankle" && side(op.side) === s && op.startTime <= t,
      );
      if (ankle?.type === "pose_ankle") {
        plants[s].rotation.multiply(pose(s + "足首").rotation);
        plants[s].pivot = ankle.pivot;
      }
      if (!ops.some((op) => op.type === "pose_toe" && side(op.side) === s))
        pose(s + "足先EX").rotation.identity();
    }
    if (swings.length) {
      const right = pose(Bones.rightFootIk).position,
        left = pose(Bones.leftFootIk).position;
      const lateral = Math.tanh(support * (style ? 1.27 : 1.22));
      const midpoint = (axis: "x" | "z") => (left[axis] + right[axis]) * 0.5;
      // Aim towards the middle of the supporting sole, not the moving
      // ankle midpoint. During a turn the shoe faces away from pelvis yaw.
      const forwardOffset = (s: Foot) => {
        const leg = body.legs[s];
        const rest = new Vector3(0, 0, (leg.toe[2] - leg.heel[2]) * 0.4);
        return rest.clone().applyQuaternion(plants[s].rotation).sub(rest);
      };
      const l = forwardOffset("左"),
        r = forwardOffset("右");
      const shift = (axis: "x" | "z") =>
        midpoint(axis) +
        lateral * 0.5 * (left[axis] - right[axis] + (axis === "x" ? body.hipWidth : 0)) +
        0.5 * ((load + lateral) * l[axis] + (load - lateral) * r[axis]);
      const explicitX =
        bodyExplicit &&
        ops.some(
          (o) =>
            (o.type === "place_body" && (o.offset.right || o.from?.right)) ||
            (o.type === "shift_weight" && /left|right/.test(o.direction)),
        );
      const explicitZ =
        bodyExplicit &&
        ops.some(
          (o) =>
            (o.type === "place_body" && (o.offset.forward || o.from?.forward)) ||
            (o.type === "shift_weight" && /forward|back/.test(o.direction)),
        );
      if (!explicitX) center.x += balance * shift("x");
      else {
        // Retain the requested double-support pose. Fill only the remaining
        // lateral support deficit in single stance. Set balance=0 for exact X.
        const residual = shift("x") - center.x;
        center.x +=
          balance * Math.min(1, load) * MathUtils.clamp(residual, -body.hipWidth * 0.4, body.hipWidth * 0.4);
      }
      if (!explicitZ)
        center.z += balance * (turnOps.length ? shift("z") : midpoint("z") * 0.45 + shift("z") * 0.55);
      center.y -= body.hipWidth * (style ? 0.055 + 0.075 * style.bounce : 0.075) * load * balance;
    }
    for (const op of turnOps) {
      const p = phase(t, op.startTime, op.endTime);
      lead -= Math.sign(op.yaw - (op.from ?? 0)) * Math.sin(Math.PI * p * 2) * Math.sin(Math.PI * p);
    }
    // Keep arms available to locomotion until their own first gesture takes
    // over. Retime only that side. The envelope and its slope vanish at
    // every boundary, including a shared tangent between adjacent targets.
    if (style)
      for (const op of armOps) {
        const a = op.startTime,
          b = op.endTime;
        if (t <= a || t >= b) continue;
        const s = side("side" in op ? op.side : op.effector);
        const u = (t - a) / (b - a),
          arc = 16 * u * u * (1 - u) * (1 - u);
        for (const joint of ["腕", "ひじ", "肩"]) {
          const lag = joint === "ひじ" ? -0.045 : joint === "肩" ? 0.035 : 0;
          const endEase = options.preciseStop ? 0 : 0.26 * u * (1 - u) * (2 * u - 1) ** 5;
          const time = t + (b - a) * (endEase + arc * (style.accent * 0.23 + lag * coordination));
          const q = pose(s + joint).rotation.copy(read(s + joint, time).rotation);
          if (joint === "腕" && op.type === "reach")
            q.premultiply(
              new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -sign(s) * arc * (op.arc ?? 0) * 0.29),
            );
        }
      }
    let reach = 0,
      energy = 0,
      gaze = 0;
    const drives = { 右: 0, 左: 0 };
    const shoulderDrives = { 右: 0, 左: 0 };
    for (const op of armOps) {
      const s = side("side" in op ? op.side : op.effector);
      const a = op.startTime,
        b = op.endTime,
        span = b - a;
      const p = phase(t, a, b),
        prep = Math.min(holds.length || style ? before(a) : Infinity, 0.18, span * 0.22) * anticipation;
      const magnitude =
        op.type === "pose_arm" ? Math.min(1, Math.hypot(op.forward ?? 0, op.outward ?? 0) / 65) : 1;
      const drive =
        Math.sin(Math.PI * phase(t, a - prep, b + Math.min(after(b), follow * 0.24))) ** 2 * magnitude;
      drives[s] += drive;
      // The reach solver uses the resting shoulder as its origin. Return
      // there on arrival, while the gaze and wrist can finish settling.
      shoulderDrives[s] += op.type === "reach" ? Math.sin(Math.PI * phase(t, a - prep, b)) ** 2 : drive;
      const arm = pose(s + "腕").rotation;
      const amount = 1 - Math.exp(-((arm.angleTo(new Quaternion()) / 1.1) ** 2));
      if (
        !armOps.some(
          (other) =>
            other !== op &&
            side("side" in other ? other.side : other.effector) === s &&
            other.startTime > op.startTime &&
            other.startTime <= t,
        ) &&
        t >= a
      ) {
        reach += sign(s) * amount;
        energy += amount;
        for (const [i, digit] of ["人", "中", "薬", "小"].entries())
          rotate(s + digit + "指１", -(0.045 + i * 0.032) * relaxation * amount, 0, 0);
      }
      gaze += sign(s) * drive;
      if (!style && op.type === "pose_arm" && p > 0 && p < 1 && coordination && !options.preciseStop) {
        // Lead with the shoulder, lag the elbow. All authored endpoints survive.
        const delay = span * 0.085 * Math.sin(p * Math.PI) ** 2 * coordination;
        if (!options.levelShoulders) pose(s + "肩").rotation.copy(read(s + "肩", t + delay).rotation);
        pose(s + "ひじ").rotation.copy(read(s + "ひじ", t - delay).rotation);
      }
    }
    // Carry a small shoulder / chest response across the lift, wave and
    // release. Keep explicit holds flat and leave isolated channels alone.
    let sway = 0,
      spring = 0;
    if (style && coordination)
      for (const op of ops) {
        if (op.type !== "oscillate" || !op.effector.endsWith("_hand")) continue;
        const a = op.startTime,
          b = op.endTime,
          span = b - a;
        const prep = Math.min(before(a), 0.22) * anticipation;
        const tail = Math.min(after(b), 0.26) * follow;
        const envelope = Math.sin(Math.PI * phase(t, a - prep, b + tail)) ** 2;
        const beat = (Math.PI * 2 * (op.cycles ?? 2) * (t - a)) / span;
        sway += sign(side(op.effector)) * style.sway * envelope * (0.65 + 0.35 * Math.sin(beat));
        spring += style.bounce * envelope * (0.6 + 0.4 * Math.cos(beat));
      }
    if (!bodyExplicit) {
      center.y -= balance * body.hipWidth * 0.11 * spring;
      center.x += balance * body.hipWidth * 0.075 * sway;
      center.x += balance * body.hipWidth * 0.062 * reach;
      center.z -= balance * body.hipWidth * 0.065 * energy;
    }
    if (has("pose_torso") && !bodyExplicit && !swings.length) {
      center.z -= balance * body.spine * 0.48 * pose(Bones.upperBody1).rotation.x;
    }
    const twist = coordination * (stride * 0.135 + reach * 0.075 + lead * 0.13);
    const lean = coordination * (0.42 * drop + 0.032 * energy + 0.06 * spring);
    if (!torsoExplicit) {
      rotate(Bones.lowerBody, -0.085 * drop * coordination, -0.52 * twist, 0);
      rotate(
        Bones.upperBody,
        0.48 * lean,
        0.5 * twist,
        options.levelShoulders ? 0 : -0.025 * coordination * support + 0.083 * coordination * sway,
      );
      rotate(Bones.upperBody1, 0.34 * lean, 0.32 * twist, 0);
      rotate(Bones.upperBody2, 0.18 * lean, 0.18 * twist, 0);
    }
    if (!options.steadyHead) {
      rotate(Bones.neck, -0.36 * lean, coordination * (0.09 * lead - 0.035 * gaze), 0);
      rotate(
        Bones.head,
        -0.38 * lean,
        coordination * (0.14 * lead - 0.065 * gaze),
        -0.17 * coordination * sway,
      );
    } else if (!authored.has(Bones.head)) {
      const q = pose(Bones.head).rotation.identity();
      for (const n of [
        Bones.allParent,
        Bones.waist,
        Bones.upperBody,
        Bones.upperBody1,
        Bones.upperBody2,
        Bones.neck,
      ])
        q.multiply(pose(n).rotation);
      q.invert();
      if (q.angleTo(new Quaternion()) > MathUtils.degToRad(78))
        throw Error("Maintaining forward gaze would exceed the neck range. Allow the head to turn.");
    }
    // Uncommanded arms settle down from the PMX bind pose. Keep this rest
    // posture on landing, so the wrists do not spring out at the last step.
    const first =
      swings[0] ?? (style && armOps.length ? { a: armOps[0].startTime, b: armOps[0].endTime } : undefined);
    const relaxAt = first
      ? Math.max(style ? first.a - before(first.a) : 0, first.a - 0.55 * anticipation)
      : 0;
    const gait = first ? ease(phase(t, relaxAt, Math.min(first.b, relaxAt + 0.86))) : 0;
    for (const s of feet) {
      if (!options.levelShoulders)
        rotate(
          s + "肩",
          -0.038 * coordination * shoulderDrives[s],
          sign(s) * 0.055 * shoulderDrives[s] * coordination,
          0,
        );
      rotate(s + "手首", -0.12 * drives[s] * relaxation, 0, 0);
      const motion = gait + (1 - gait) * Math.tanh(energy + drop);
      const counter = coordination * sign(s) * (stride * 0.28 - reach * 0.085 + lead * 0.1);
      // Keep a small abduction reserve beside the hips for the free hand.
      if (style && coordination) {
        const firstArm = armOps.find((o) => side("side" in o ? o.side : o.effector) === s);
        const free = firstArm ? 1 - ease(phase(t, firstArm.startTime, firstArm.endTime)) : 1;
        // Only add free swing while this side has no commanded target.
        // Later keys must not force a bind-pose arm during the approach.
        if (free) {
          // Preserve clearance on the inside of a torso roll. The hand
          // follows the rib cage while the garment stays with the pelvis.
          const roll = pose(Bones.upperBody1).rotation.z + pose(Bones.upperBody2).rotation.z;
          const clearance = torsoExplicit ? Math.hypot(roll, 0.01) - 0.01 : 0;
          const down = motion * (0.45 - 0.025 * style.bounce - clearance);
          pose(s + "腕").rotation.premultiply(
            new Quaternion().setFromEuler(
              new Euler(free * (counter - 0.52 * drop * coordination), 0, free * sign(s) * down),
            ),
          );
          pose(s + "ひじ").rotation.premultiply(
            new Quaternion().setFromEuler(new Euler(-0.145 * motion * free, 0, 0)),
          );
        }
        continue;
      }
      const lowerArm = MathUtils.lerp(0.76 * relaxation, Math.min(0.45, 0.86 * relaxation), gait);
      rotate(s + "腕", counter - 0.6 * drop * coordination, 0, sign(s) * motion * lowerArm * coordination);
      rotate(s + "ひじ", -0.14 * motion * coordination, 0, 0);
    }
    // A lateral wave is in the chest plane, independent of the forearm's
    // changing twist. Give the elbow a smaller share of the same movement.
    for (const op of ops) {
      if (
        op.type !== "oscillate" ||
        op.axis !== "horizontal" ||
        !op.effector.endsWith("_hand") ||
        t < op.startTime ||
        t > op.endTime
      )
        continue;
      const s = side(op.effector);
      const upper = pose(s + "肩")
        .rotation.clone()
        .multiply(pose(s + "腕").rotation);
      const elbow = pose(s + "ひじ").rotation,
        wrist = pose(s + "手首").rotation;
      const angle = 2 * Math.atan2(wrist.z, wrist.w);
      const roll = (q: Quaternion, angle: number) =>
        new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1).applyQuaternion(q.clone().invert()), angle);
      if (style && !has("bend_elbow")) elbow.premultiply(roll(upper, 0.17 * coordination * angle));
      else if (!has("bend_elbow") && !has("reach"))
        elbow.premultiply(roll(upper, 0.22 * coordination * angle));
      wrist.copy(roll(upper.multiply(elbow).multiply(pose(s + "手捩").rotation), angle));
    }
    if (prior && blend && t < startTime + 0.32) {
      if (style) entry ??= evaluate(startTime, false).pose;
      const weight = ease(phase(t, startTime, Math.min(duration, startTime + 0.32)));
      for (const name of names) {
        // Foot targets and cumulative root already share
        // the same tracks. Blending a solved leg would spoil its contact.
        if (name === Bones.allParent || /足|ひざ/.test(name)) continue;
        const old = prior.sample(name, startTime);
        const current = pose(name);
        if (name === Bones.center) {
          // Blend only the procedural balance offset. Keep the underlying
          // position curve and velocity, and project the pelvis exactly once.
          old.position.y -= prior.pelvisCorrection(startTime);
          old.position.add(read(name, t).position).sub(read(name, startTime).position);
          current.position.lerp(old.position, 1 - weight);
        } else if (!authored.has(name)) current.rotation.slerp(old.rotation, 1 - weight);
        else if (/腕|肩|ひじ/.test(name)) {
          const initial = entry ? entry(name).rotation.clone() : read(name, startTime).rotation;
          current.rotation.premultiply(
            old.rotation.multiply(initial.invert()).slerp(new Quaternion(), weight),
          );
        }
      }
    }
    // A legacy held torso can arrive with straight knees. Switching the
    // extension reserve instantly would move both hinges on the first frame.
    const softness =
      style && prior && prior.softKnees !== softKnees
        ? MathUtils.lerp(
            Number(prior.softKnees),
            Number(softKnees),
            ease(phase(t, startTime, Math.min(duration, startTime + 0.32))),
          )
        : Number(softKnees);
    const correction = solve(pose, plants, softness);
    return { pose, correction };
  }
  // Same pure time function for sequential, random access and export. A cache
  // only avoids repeating the two-leg solve for each bone at this timestamp.
  let lastTime = NaN,
    last: ReturnType<typeof evaluate>;
  function at(t: number) {
    if (t !== lastTime) {
      last = evaluate(t);
      lastTime = t;
    }
    return last;
  }
  return {
    names,
    duration,
    swings,
    softKnees,
    sample(n: string, t: number) {
      const c = at(t).pose(n);
      return { rotation: c.rotation.clone(), position: c.position.clone() };
    },
    pelvisCorrection: (t: number) => at(t).correction,
  };
}
