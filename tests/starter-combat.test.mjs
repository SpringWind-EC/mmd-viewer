import { test } from "node:test";
import assert from "node:assert/strict";
import { planSchema } from "../server/src/plan-schema.ts";
import { jab, stance, uppercut } from "../src/starters/combat.ts";
import { makeRig } from "./helpers/motion-rig.mjs";

const rig = makeRig();
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const levels = ["mild", "medium", "strong"];

function checkGuard(p) {
  for (const s of ["左", "右"]) {
    const wrist = p[s + "手首"];
    assert.ok(wrist[1] > p.頭[1] - 1.6 && wrist[2] > p.頭[2] + 2);
    assert.ok(wrist[1] > p[s + "ひじ"][1] + 1.8);
    assert.ok(distance(wrist, p[s + "中指３"]) < .9, "closed fist");
  }
  assert.ok(p.左手首[2] > p.右手首[2] + .8, "left glove leads");
}

test("combat starters step into a staggered guard and keep both feet fixed through the strike", () => {
  for (const move of [stance, jab, uppercut]) {
    for (const duration of [.5, 5]) {
      let depth = 0;
      for (const level of levels) {
        const plan = planSchema.parse(move(duration, level));
        rig.load(plan);
        const frames = Array.from({ length: 41 }, (_, i) => rig.sample(i * duration / 40, false));
        const start = frames[0].p, end = frames.at(-1).p;
        checkGuard(end);
        assert.ok(start.センター[1] - end.センター[1] > depth);
        depth = start.センター[1] - end.センター[1];
        assert.ok(end.左足首D[2] > start.左足首D[2] + 1);
        assert.ok(end.左足首D[0] > start.左足首D[0] + .5);
        assert.ok(frames.some(r => r.sole.左 > .2), "lead shoe lifts");
        for (const { t, p, sole } of frames) {
          assert.ok(sole.左 > 0 && sole.右 > 0);
          for (const point of ["toe", "heel"]) {
            assert.ok(distance(p["右" + point], start["右" + point]) < 1e-4);
            if (t >= duration * (move === stance ? .46 : .25))
              assert.ok(distance(p["左" + point], end["左" + point]) < 1e-4);
          }
        }
        if (move === stance)
          for (const joint of Object.keys(end))
            assert.ok(distance(frames[35].p[joint], end[joint]) < 1e-4, "hold after settling");
      }
    }
  }
});

test("jab extends the left arm straight down the center line and retracts to guard", () => {
  let reach = 0;
  for (const level of levels) {
    rig.load(jab(1.5, level));
    const guard = rig.sample(.25 * 1.5, false).p, hit = rig.sample(.49 * 1.5, false).p;
    const extension = distance(hit.左腕, hit.左手首);
    assert.ok(extension > 5.1 && extension > reach);
    reach = extension;
    assert.ok(hit.左手首[2] > guard.左手首[2] + 2.2);
    assert.ok(Math.abs(hit.左手首[0] - hit.頭[0]) < .5);
    assert.ok(Math.abs(hit.左手首[1] - guard.左手首[1]) < .6);
    assert.ok(distance(hit.右手首, hit.頭) < 3.2, "keep the rear glove up");
    checkGuard(rig.sample(1.5, false).p);
  }
});

test("uppercut dips over the rear leg then drives a bent right arm up past the chin", () => {
  let rise = 0;
  for (const level of levels) {
    rig.load(uppercut(1.5, level));
    const low = rig.sample(.45 * 1.5, false).p, high = rig.sample(.66 * 1.5, false).p;
    const lift = high.右手首[1] - low.右手首[1];
    assert.ok(lift > 3.8 && lift > rise);
    rise = lift;
    assert.ok(high.センター[1] > low.センター[1] + .45);
    assert.ok(low.右腕[2] < low.左腕[2] && high.右腕[2] > high.左腕[2], "shoulders turn");
    assert.ok(high.右手首[1] > high.頭[1]);
    assert.ok(high.右手首[1] > high.右ひじ[1] + 2);
    assert.ok(distance(high.右手首, high.右腕) < 4.5);
    assert.ok(distance(high.左手首, high.頭) < 3.2);
    checkGuard(rig.sample(1.5, false).p);
  }
});
