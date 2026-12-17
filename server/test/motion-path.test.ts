import assert from "node:assert/strict";
import { test } from "node:test";
import { generatedProgramSchema, planSchema } from "../src/plan-schema.js";
import { openSqliteStore } from "../src/sqlite-store.js";

test("authored paths round-trip through plan storage without relaxing live generation", () => {
  const travel = {
    type: "travel_path",
    target: "rightFootIk",
    points: [
      [0, 0, 0, 0],
      [0.5, 1, 0.4, 0.1],
      [1, 1, 0, 0],
    ],
  };
  const turn = {
    type: "turn_path",
    target: "head",
    points: [
      [0, 0, 0, 0],
      [1, 12, -20, 5],
    ],
  };
  const input = { duration: 2, operators: [travel, turn] };
  const plan = planSchema.parse(input);
  assert.deepEqual(plan, input);
  assert.equal(generatedProgramSchema.safeParse(input).success, false);
  const store = openSqliteStore(":memory:");
  try {
    const user = store.createUser("author@example.com", "local-test");
    assert.ok(user);
    const saved = store.createPlan(user.id, "Step", plan);
    assert.deepEqual(store.getPlan(user.id, saved.id)?.plan, input);
  } finally {
    store.close();
  }
  for (const op of [
    { ...travel, target: "head" },
    { ...turn, target: "arbitrary" },
    { ...travel, points: [...travel.points].reverse() },
  ]) {
    assert.equal(planSchema.safeParse({ duration: 2, operators: [op] }).success, false);
  }
});

test("mechanics controls survive SQLite and reject out-of-range or unknown settings", () => {
  const store = openSqliteStore(":memory:");
  try {
    const user = store.createUser("controls@example.com", "local-test");
    assert.ok(user);
    const program = { duration: 1.5, operators: [
      { type: "pose_ankle", side: "right", pitch: 10, pivot: "toe" },
    ] };
    for (const mechanics of [false, { balance: 0, relaxation: 1, stillTorso: true, preciseStop: true }]) {
      const input = { ...program, mechanics };
      const saved = store.createPlan(user.id, "Pivot", planSchema.parse(input));
      assert.deepEqual(store.getPlan(user.id, saved.id)?.plan, input);
    }
    for (const mechanics of [{ balance: -1 }, { anticipation: 1.1 }, { steadyHead: 1 }, { unknown: true }]) {
      assert.equal(planSchema.safeParse({ ...program, mechanics }).success, false);
    }
  } finally {
    store.close();
  }
});
