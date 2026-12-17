import { Quaternion, Vector3 } from "three";
import { withMechanics, type Mechanics } from "./BodyMechanics";
import type { RotationMode, RotationModeMap } from "./primitives";

export type ChannelKeys = { bones: string[]; positions: string[] };
export type MotionFrame = {
  time: number;
  channels?: ChannelKeys;
  bones?: Record<string, number[]>;
  positions?: Record<string, number[]>;
  rotationModes?: RotationModeMap;
};
export type MotionData = {
  mechanics?: Mechanics;
  sourceFormat?: string;
  interpolation?: "tracks";
  duration?: number;
  loop?: boolean;
  holdFinalPose?: boolean;
  rotationMode?: RotationMode;
  positionMode?: "absolute" | "offset";
  keyframes: MotionFrame[];
};
export type RestPose = {
  restPose: Record<string, Quaternion>;
  restPosition: Record<string, Vector3>;
};

type Key<T> = { time: number; value: T };
type Interval<T> = { start: number; span: number; a: T; b: T; c: T; d: T };

// PCHIP's weighted harmonic mean in units/second. Flat intervals, local
// extrema and incompatible directions get zero velocity on both sides.
function tangent(before: Vector3, after: Vector3, left: number, right: number) {
  const w1 = 2 * right + left, w2 = right + 2 * left;
  function component(a: number, b: number) {
    return a * b <= 0 ? 0 : (w1 + w2) / (w1 / a + w2 / b);
  }
  return new Vector3(component(before.x, after.x), component(before.y, after.y),
    component(before.z, after.z));
}

// Rotation vector of the shortest relative turn in the local joint frame.
function rotationVector(a: Quaternion, b: Quaternion) {
  const q = a.clone().invert().multiply(b);
  const v = new Vector3(q.x, q.y, q.z);
  const length = v.length();
  return length < 1e-12 ? new Vector3() : v.multiplyScalar(2 * Math.atan2(length, q.w) / length);
}

function rotationControl(q: Quaternion, velocity: Vector3, seconds: number) {
  const angle = velocity.length();
  if (!angle) return q;
  return q.clone().multiply(new Quaternion().setFromAxisAngle(
    velocity.clone().divideScalar(angle), seconds * angle
  )).normalize();
}

// Both representations share one velocity at a knot, including joins
// between appended segments. Only a closed track can share a loop tangent.
function intervals<T>(keys: Key<T>[], closed: boolean,
  difference: (a: T, b: T) => Vector3,
  control: (a: T, v: Vector3, dt: number) => T
): Interval<T>[] {
  const spans = keys.slice(1).map((key, i) => key.time - keys[i].time);
  const speeds = spans.map((span, i) =>
    difference(keys[i].value, keys[i + 1].value).divideScalar(span));
  const velocities = keys.map((_, i) => {
    if (!closed && (i === 0 || i === spans.length)) return new Vector3();
    const left = i === 0 ? spans.length - 1 : i - 1;
    const right = i === spans.length ? 0 : i;
    return tangent(speeds[left], speeds[right], spans[left], spans[right]);
  });
  return spans.map((span, i) => ({
    start: keys[i].time, span,
    a: keys[i].value, d: keys[i + 1].value,
    b: control(keys[i].value, velocities[i], span / 3),
    c: control(keys[i + 1].value, velocities[i + 1], -span / 3),
  }));
}

function sample<T>(track: Interval<T>[], time: number, evaluate: (s: Interval<T>, t: number) => T) {
  let low = 0, high = track.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >>> 1;
    if (track[mid].start > time) high = mid - 1;
    else low = mid;
  }
  const s = track[low];
  return evaluate(s, Math.max(0, Math.min(1, (time - s.start) / s.span)));
}

// Cubic Hermite in equivalent Bezier form.
function position({ a, b, c, d }: Interval<Vector3>, t: number) {
  if (a.equals(d)) return a.clone();
  const u = 1 - t;
  return a.clone().multiplyScalar(u ** 3).addScaledVector(b, 3 * t * u * u)
    .addScaledVector(c, 3 * u * t * t).addScaledVector(d, t ** 3);
}

// Spherical de Casteljau keeps intermediate orientations on the unit sphere.
function rotation({ a, b, c, d }: Interval<Quaternion>, t: number) {
  if (a.equals(d)) return a.clone();
  const ab = a.clone().slerp(b, t);
  const bc = b.clone().slerp(c, t);
  const cd = c.clone().slerp(d, t);
  return ab.slerp(bc, t).slerp(bc.slerp(cd, t), t).normalize();
}

// Curves are built once on load, after the entire sequence has been joined.
// Return rest-relative controllers for both the player and the VMD writer.
export function buildMotionTracks(motion: MotionData, rest?: RestPose) {
  const frames = [...motion.keyframes].sort((a, b) => a.time - b.time);
  const duration = motion.duration ?? frames.at(-1)?.time ?? 0;
  const raw = motion.sourceFormat === "raw-vmd-json";
  const names = new Set(frames.flatMap(f => [
    ...Object.keys(f.bones ?? {}), ...Object.keys(f.positions ?? {}),
  ]));
  const rotations = new Map<string, Interval<Quaternion>[]>();
  const positions = new Map<string, Interval<Vector3>[]>();
  for (const name of names) {
    const turns = new Map<number, Quaternion>();
    const moves = new Map<number, Vector3>();
    for (const frame of frames) {
      // A composed frame can contain samples of many other clips. Only
      // authored events (or a complete segment boundary) are actual keys.
      const q = frame.bones?.[name], p = frame.positions?.[name];
      // Sparse VMD channels clamp to their first/last authored samples.
      // An empty manual pose, unlike an unrelated sparse key, means rest.
      const boundary = !raw && (frame === frames[0] || frame === frames.at(-1) ||
        motion.interpolation === "tracks" ||
        (!Object.keys(frame.bones ?? {}).length && !Object.keys(frame.positions ?? {}).length));
      if (frame.channels ? frame.channels.bones.includes(name) : q || boundary) {
        const value = q ? new Quaternion().fromArray(q).normalize() : new Quaternion();
        const mode = frame.rotationModes?.[name] ?? motion.rotationMode ?? "absolute";
        if (q && mode === "absolute" && rest?.restPose[name]) {
          value.premultiply(rest.restPose[name].clone().invert());
        }
        turns.set(frame.time, value);
      }
      if (frame.channels ? frame.channels.positions.includes(name) : p || boundary) {
        const value = p ? new Vector3().fromArray(p) : new Vector3();
        if (p && motion.positionMode === "absolute" && rest?.restPosition[name]) {
          value.sub(rest.restPosition[name]);
        }
        moves.set(frame.time, value);
      }
    }
    const qs = Array.from(turns, ([time, value]) => ({ time, value }));
    const ps = Array.from(moves, ([time, value]) => ({ time, value }));
    if (qs.length === 1) qs.push({ time: qs[0].time + 1, value: qs[0].value });
    if (ps.length === 1) ps.push({ time: ps[0].time + 1, value: ps[0].value });
    for (let i = 1; i < qs.length; ++i) {
      const q = qs[i].value;
      if (qs[i - 1].value.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
    }
    if (qs.length > 1) rotations.set(name, intervals(qs,
      !!motion.loop && Math.abs(qs[0].value.dot(qs.at(-1)!.value)) > 1 - 1e-12,
      rotationVector, rotationControl));
    if (ps.length > 1) positions.set(name, intervals(ps,
      !!motion.loop && ps[0].value.distanceToSquared(ps.at(-1)!.value) < 1e-20,
      (a, b) => b.clone().sub(a), (p, v, dt) => p.clone().addScaledVector(v, dt)));
  }
  const tracks = {
    names, duration, swings: [], pelvisCorrection: (_time: number) => 0,
    sample(name: string, time: number) {
      const qs = rotations.get(name), ps = positions.get(name);
      return {
        rotation: qs ? sample(qs, time, rotation) : new Quaternion(),
        position: ps ? sample(ps, time, position) : new Vector3(),
      };
    },
  };
  return motion.mechanics ? withMechanics(motion.mechanics, names, duration, tracks.sample) : tracks;
}

// Report the amount of vertical travel that cannot be reconciled with the
// planted feet. Sample authored extrema too, even on sub-frame intervals.
export function constraintNotice(motion: MotionData) {
  if (!motion.mechanics) return null;
  const tracks = buildMotionTracks(motion);
  let peak = 0, time = 0;
  const check = (t: number) => {
    const delta = tracks.pelvisCorrection(t);
    if (Math.abs(delta) > Math.abs(peak)) {
      peak = delta;
      time = t;
    }
  };
  motion.keyframes.forEach(frame => check(frame.time));
  for (let i = 0; i < tracks.duration * 30; i++) check(i / 30);
  if (Math.abs(peak) < motion.mechanics.body.height * .003) return null;
  return `Leg reach limited the requested pelvis height. Adjusted ${peak < 0 ? "down" : "up"} by up to ${Math.abs(peak).toFixed(3)} units at ${time.toFixed(2)} s to preserve foot contact.`;
}
