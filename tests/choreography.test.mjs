import test from "node:test";
import assert from "node:assert/strict";
import { makeRig } from "./helpers/motion-rig.mjs";
import { observe, winding, cycles } from "./helpers/choreography-metrics.mjs";
import {
  chain,
  primary,
  invalid,
  scripts,
  score,
  turn,
  wave,
  arm,
  cue,
} from "./helpers/choreography-fixtures.mjs";
import { decodeChoreography } from "../server/src/choreography.ts";
import { planSchema } from "../server/src/plan-schema.ts";
import { completePlan, planContext } from "../src/engine/PlanChain.ts";
const rig = makeRig();
const generate = (result, p = null) => completePlan(p, decodeChoreography({ result }, planContext(p)).plan);
const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const near = (a, b, t = 1e-5) => assert.ok(Math.abs(a - b) < t, a + " vs " + b);

test("scripted turn, lift, two complete waves and soft landing on both anatomical sides", () => {
  for (const [id, s, sign] of [
    ["primary", "right", 1],
    ["mirror", "left", -1],
  ]) {
    const p = generate(scripts[id][1]);
    const m = rig.load(p);
    assert.equal(m.duration, 4);
    assert.equal(m.loop, false);
    const result = observe(rig.run(m, 120, false), m.mechanics.body, s, sign);
    for (const [name, pass] of Object.entries(result.checks)) assert.ok(pass, id + " " + name);
    const a = rig.sample(3.999, false),
      b = rig.sample(4, false);
    for (const n in a.p) assert.ok(dist(a.p[n], b.p[n]) < 0.0002);
    assert.deepEqual(rig.sample(5, false).p, b.p);
  }
});
test("relative turns preserve direction and winding, steps follow the new local forward", () => {
  const rows = rig.run(generate(scripts.forward[1]), 30, false);
  near(rows.at(-1).p.左足首D[0] - rows[46].p.左足首D[0], -1.25);
  near(winding(rig.run(generate(scripts.spin[1]), 30, false)).signed, 360);
  const p = generate(score(2, [turn(-90, 0, 1.5)], { initial: "continue" }), generate(scripts.spin[1]));
  near(winding(rig.run(p, 30, false)).signed, 270);
});
test("a held sequence owns its ancestry and does not reset the wrist or elbow at a delayed release", () => {
  let p = null;
  for (const [, intent] of chain) p = generate(intent, p);
  assert.equal(p.segments.length, 3);
  const a = rig.run(p, 120, false);
  near(winding(a).signed, -90);
  assert.equal(cycles(a, "right", 3.6, 5.1).cycles, 2);
  for (const r of a.filter((r) => r.t >= 3.6 && r.t <= 5.1)) assert.ok(r.p.右手首[1] - r.p.右肩[1] > 0.4);
  const stored = planSchema.parse(JSON.parse(JSON.stringify(p)));
  rig.load(stored);
  for (const i of [768, 192, 191, 193, 431, 432, 433, 500, 0, 245])
    assert.deepEqual(rig.sample(i / 120, false), a[i]);
  for (const t of [1.6, 3.6]) {
    const left = rig.sample(t - 0.0001, false),
      right = rig.sample(t + 0.0001, false);
    for (const n in left.p) assert.ok(dist(left.p[n], right.p[n]) < 0.001, n);
  }
  assert.deepEqual(generate(primary, p), generate(primary));
  assert.equal(
    generate(score(1, [arm("left", "raised", 0, 1)], { initial: "continue" }), stored).segments.length,
    4,
  );
  assert.throws(() => generate(chain[2][1]));
});
test("mechanics settings and a later isolated wrist do not change a finished step or reach", () => {
  const first = generate(chain[0][1]);
  const b = {
    duration: 1,
    continuePrevious: true,
    mechanics: { stillTorso: true },
    operators: [{ type: "pose_arm", side: "right", forward: 30 }],
  };
  const a = rig.run(first, 30, false);
  const joined = rig.run(completePlan(first, b), 30, false);
  for (const [i, r] of a.entries()) assert.deepEqual(joined[i], r);
  const prior = generate(scripts.fast[1]);
  const next = generate({ ...scripts.wrist[1], initial: "continue" }, prior);
  const before = rig.run(prior, 30, false),
    after = rig.run(next, 30, false);
  assert.deepEqual(after.slice(0, before.length), before);
  for (const r of after.slice(before.length))
    for (const n of ["下半身", "頭", "左手首", "右ひじ"]) near(dist(r.p[n], before.at(-1).p[n]), 0);
});
test("long choreography keeps complete waves and resolves only safe cuts", () => {
  const p = generate(scripts.long[1]);
  assert.equal(p.segments.length, 2);
  const a = rig.run(p, 120, false);
  assert.equal(a.at(-1).t, 8);
  assert.equal(cycles(a, "right", 6.45, 7.25).cycles, 1);
  const t = p.segments[0].duration,
    l = rig.sample(t - 0.0001, false),
    r = rig.sample(t + 0.0001, false);
  for (const n in l.p) assert.ok(dist(l.p[n], r.p[n]) < 0.002);
});
test("pause, lifted left hand, isolated wrist and count survive independent channel composition", () => {
  const a = rig.run(generate(scripts.lean[1]), 30, false);
  for (const r of a.slice(30, 46)) assert.deepEqual(r.p, a[30].p);
  const w = rig.run(generate(scripts.wrist[1]), 120, false);
  assert.equal(cycles(w, "right", 0, 2.4).cycles, 3);
  for (const r of w)
    for (const n of ["下半身", "頭", "左手首", "右ひじ"]) assert.deepEqual(r.p[n], w[0].p[n]);
  const both = rig.run(generate(scripts.both[1]), 30, false);
  assert.ok(both.at(-1).p.左手首[1] > both.at(-1).p.左肩[1]);
  assert.equal(cycles(both, "right", 1, 2.6).cycles, 2);
});
test("reject unrepresentable dependencies, conflicts, invalid metadata and unbounded expansion", () => {
  for (const [name, bad] of Object.entries(invalid)) assert.throws(() => generate(bad), undefined, name);
  for (const events of [
    [],
    [turn(NaN, 0, 1)],
    [wave("left", 1, 0, 1)],
    [arm("left", "raised", 0, 1), wave("right", 1, 1, 2)],
    [turn(180, 0, 0.2)],
    Array(41).fill(cue("hold", 0, 0.5)),
    [arm("right", "raised", 0, 1), wave("right", 1, 1, 3), arm("right", "rest", 1.5, 2)],
  ])
    assert.throws(() => generate(score(4, events)));
  const full = {
    segments: Array.from({ length: 64 }, (_, i) => ({ ...generate(primary), continuePrevious: i > 0 })),
  };
  assert.throws(() => generate(chain[1][1], full), /64/);
  assert.throws(() => completePlan(null, chain[0][1].events));
});
test("style and tempo preserve the requested number of cycles", () => {
  const cases = ["gentle", "energetic", "sharp", "slow", "fast"].map((k) => {
    const p = generate(scripts[k][1]),
      r = rig.run(p, 120, false),
      e = scripts[k][1].events.find((x) => x.type === "wave");
    const v = cycles(r, e.side, e.start, e.end);
    assert.equal(v.cycles, 2);
    return { p, v };
  });
  assert.ok(cases[0].v.range < cases[1].v.range);
  assert.equal(cases[2].p.mechanics.preciseStop, true);
  assert.equal(cases[2].p.mechanics.followThrough, 0);
});
