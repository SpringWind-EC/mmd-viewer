import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeChoreography, PlanningError } from "../src/choreography.js";
import { planSchema } from "../src/plan-schema.js";
const score = {
  duration: 3,
  initial: "new",
  style: "playful",
  isolation: "none",
  feet: "free",
  frame: "character",
  stop: "soft",
  finish: "hold",
};
const walk = { type: "walk", stride: 0.6, steps: 3, side: "left", start: 0, end: 2 };
const zero = { up: 0, right: 0, forward: 0 };
const context = {
  segments: 1,
  heading: -90,
  feet: { left: zero, right: zero },
  hands: { left: "relaxed", right: "relaxed" },
  center: zero,
  lean: 12,
} as const;
test("resolved walk and concurrent point are bounded and round-trip without a preset lookup", () => {
  const { plan } = decodeChoreography({
    result: {
      ...score,
      events: [walk, { type: "point", direction: "forward", side: "right", start: 0.75, end: 2 }],
    },
  });
  assert.ok("operators" in plan);
  assert.equal(plan.operators.length, 9);
  assert.deepEqual(planSchema.parse(JSON.parse(JSON.stringify(plan))), plan);
  const changed = { ...plan, mechanics: { phrasing: { version: 1, sway: 1.2, accent: 0, bounce: 0.1 } } };
  assert.ok(!planSchema.safeParse(changed).success);
});
test("incompatible directions, stance, inherited lean and invalid rise fail with instructions", () => {
  const run = (events: unknown[], extra: object = {}) =>
    decodeChoreography({ result: { ...score, events, ...extra } }, context);
  assert.throws(() => run([{ ...walk, steps: 4 }]), /stance/);
  assert.throws(() => run([{ ...walk, stride: 0 }]), /stride/);
  assert.throws(() => run([{ type: "rise", start: 0, end: 1 }]), /crouched/);
  assert.throws(
    () => run([{ type: "point", direction: "door", side: "left", start: 0, end: 1 }]),
    PlanningError,
  );
  assert.throws(() => run([walk], { initial: "continue", finish: "relaxed" }), /recentering/);
  run([walk, { type: "transition", start: 2, end: 3 }], { initial: "continue", finish: "relaxed" });
});
