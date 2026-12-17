import { Quaternion, Vector3 } from "three";

const displacement = (a, b) => new Vector3().fromArray(b).sub(new Vector3().fromArray(a));
function unit(q) {
  const r = new Quaternion().fromArray(q);
  if (!(r.lengthSq() > 0)) throw Error("Invalid solved quaternion");
  return r.normalize();
}

// The shorter chord is sign-invariant and retains precision for tiny angles.
function degrees(a, b) {
  const sign = a.dot(b) < 0 ? -1 : 1;
  const chord = Math.hypot(a.x - sign * b.x, a.y - sign * b.y, a.z - sign * b.z, a.w - sign * b.w);
  return (720 / Math.PI) * Math.asin(Math.min(1, chord / 2));
}

function metric() {
  return { n: 0, mean: 0, max: 0, frame: null, joint: null };
}

function add(result, value, frame, joint) {
  if (!Number.isFinite(value)) throw Error(`Invalid sample at frame ${frame}, joint ${joint}`);
  result.mean += (value - result.mean) / ++result.n;
  if (result.n === 1 || value > result.max) Object.assign(result, { max: value, frame, joint });
}

// Compare signed world displacements and rotations across a cut. Fast movement
// in the source is expected, so the error is measured against that same step.
function edge(a, b, frame) {
  const position = metric(), rotation = metric(), sole = metric();
  for (const name of Object.keys(b.reference.p)) {
    const delta = (key) => displacement(a[key].p[name], b[key].p[name]);
    add(position, delta("reference").distanceTo(delta("actual")), frame, name);
  }
  for (const name of Object.keys(b.reference.q)) {
    const delta = (key) => unit(b[key].q[name]).multiply(unit(a[key].q[name]).invert()).normalize();
    add(rotation, degrees(delta("reference"), delta("actual")), frame, name);
  }
  for (const side of Object.keys(b.reference.sole)) {
    const delta = (key) => b[key].sole[side] - a[key].sole[side];
    add(sole, Math.abs(delta("reference") - delta("actual")), frame, side);
  }
  return { from: frame - 1, to: frame, position, rotation, sole };
}

// Arrays are section-local, report frames are global. Supply the last solved
// {reference, actual} pair of the preceding section for the incoming seam.
export function comparePerformance(reference, actual, firstFrame, previous) {
  const frames = reference.length;
  if (!frames || frames !== actual.length || (firstFrame === 0 && frames < 2))
    throw Error("Expected matching nonempty solved sections and an opening dance pose");
  // The source opens with a calibration pose. Hold the first dance pose over it.
  const pair = (i) => ({
    reference: reference[firstFrame === 0 && i === 0 ? 1 : i],
    actual: actual[i],
  });
  const position = metric(), rotation = metric(), sole = metric();
  const contact = { threshold: 0.06, disagreements: 0, samples: 0 };
  const names = Object.keys(reference[0].p), turns = Object.keys(reference[0].q);
  const sides = Object.keys(reference[0].sole);
  for (let i = 0; i < frames; i++) {
    const { reference: r, actual: a } = pair(i), frame = firstFrame + i;
    for (const n of names) add(position, displacement(r.p[n], a.p[n]).length(), frame, n);
    for (const n of turns) add(rotation, degrees(unit(r.q[n]), unit(a.q[n])), frame, n);
    for (const s of sides) {
      add(sole, Math.abs(r.sole[s] - a.sole[s]), frame, s);
      contact.samples++;
      if ((r.sole[s] <= contact.threshold) !== (a.sole[s] <= contact.threshold)) contact.disagreements++;
    }
  }
  return {
    firstFrame, frames, position, rotation, sole, contact,
    seam: previous ? edge(previous, pair(0), firstFrame) : null,
    firstStep: frames > 1 ? edge(pair(0), pair(1), firstFrame + 1) : null,
    lastStep: frames > 1 ? edge(pair(frames - 2), pair(frames - 1), firstFrame + frames - 1) : null,
  };
}
