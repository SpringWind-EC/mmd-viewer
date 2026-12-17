import fs from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { Vector3, Quaternion } from "three";
import { buildApp } from "../../server/src/app.ts";
import { openSqliteStore } from "../../server/src/sqlite-store.ts";
import { planSchema } from "../../server/src/plan-schema.ts";

import { makeRig, passage, readVmd } from "./motion-rig.mjs";
import { observe, cycles, winding } from "./choreography-metrics.mjs";
import { solvedMetrics } from "./solved-metrics.mjs";
import { compare, contactEvents, controllerRates, physical } from "./motion-metrics.mjs";
import { constraintNotice } from "../../src/engine/MotionTracks.ts";
import { VMDExporter } from "../../src/engine/VMDExporter.ts";
import { segmentsOf } from "../../src/engine/PlanChain.ts";
export async function verify(root, scripts, invalid, chain, stage5 = false) {
  const read = (n) => JSON.parse(fs.readFileSync(root + n + ".json"));
  const save = (n, data) => fs.writeFileSync(root + n + ".json", JSON.stringify(data, null, 2));
  for (const dir of ["solved", "vmd"]) fs.mkdirSync(root + dir, { recursive: true });
  const db = root + "verification-" + randomUUID() + ".sqlite";
  const viewer = read("viewer");
  const programs = stage5 ? {} : { manual: read("manual") },
    responses = {},
    requests = {},
    failures = {};
  const fresh = fs.existsSync(root + "fresh.json") ? read("fresh") : {};
  const all = Object.entries({
    ...scripts,
    ...fresh,
    ...Object.fromEntries(Object.entries(invalid).map(([id, x]) => [id, [id, x]])),
  });
  for (let i = 0; i < all.length; i += 5) {
    const store = openSqliteStore(":memory:");
    const app = await buildApp(store, async (_, prompt) =>
      JSON.stringify({ result: all.find(([, x]) => x[0] === prompt)[1][1] }),
    );
    const auth = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "isolated@example.test", password: randomUUID() },
    });
    for (const [id, [prompt]] of all.slice(i, i + 5)) {
      const payload = { format: "choreography", prompt };
      const response = await app.inject({
        method: "POST",
        url: "/api/generate/plan",
        headers: { cookie: auth.headers["set-cookie"].split(";")[0] },
        payload,
      });
      const { intent, plan, error } = response.json();
      responses[id] = {
        prompt,
        intent,
        plan,
        error,
        status: response.statusCode,
        requestBytes: Buffer.byteLength(JSON.stringify(payload)),
        responseBytes: Buffer.byteLength(response.body),
      };
      if (id in invalid) {
        assert.equal(response.statusCode, 422, id);
        failures[id] = error;
        continue;
      }
      assert.equal(response.statusCode, 200, id + error);
      programs[id] = plan;
      requests[id] = { prompt, intent };
    }
    await app.close();
    store.close();
  }
  assert.deepEqual(stage5 ? programs.natural4 : programs.primary, viewer.primary.plan);
  programs.chain = viewer.direct;
  programs.reopened = viewer.reopened;
  if (fs.existsSync(root + "live.json"))
    for (const [id, v] of Object.entries(read("live"))) {
      if (v.viewer) {
        programs[id] = v.plan;
        requests[id] = { prompt: read("provider" + id.at(-1)).prompt, intent: v.intent };
      }
    }
  const combined = {
    prompt: chain.map((x) => x[0]).join(" "),
    intent: {
      duration: 6.4,
      events: chain.flatMap(([, p], i) =>
        p.events.map((e) => ({
          ...e,
          start: +(e.start + [0, 1.6, 3.6][i]).toFixed(6),
          end: +(e.end + [0, 1.6, 3.6][i]).toFixed(6),
        })),
      ),
    },
  };
  requests.chain = requests.reopened = combined;
  if (stage5) {
    for (const [id, { plan, prompt, intent }] of Object.entries(read("frozen"))) {
      programs[id] = plan;
      requests[id] = { prompt, intent };
    }
  } else requests.manual = requests.primary;
  save("programs", programs);
  save("responses", responses);
  save("requests", requests);
  let store = openSqliteStore(db);
  const user = store.createUser("isolated@example.test", "unused");
  const ids = Object.fromEntries(
    Object.entries(programs).map(([id, p]) => [id, store.createPlan(user.id, id, planSchema.parse(p)).id]),
  );
  store.close();
  store = openSqliteStore(db);
  const rig = makeRig(),
    body = read(stage5 ? "solved/before6.compiled" : "before.compiled").mechanics.body;
  const metrics = {},
    checks = {},
    fps = 30,
    ms = 120;
  const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  const grid = (rows) => rows.filter((_, i) => !(i % 4));
  const interesting = process.argv.slice(2);
  if (interesting.length) {
    Object.assign(metrics, read("metrics"));
    Object.assign(checks, read("verification"));
  }
  for (const [id, p] of Object.entries(programs)) {
    if (interesting.length && !interesting.includes(id)) continue;
    const m = rig.load(p),
      d = m.duration,
      events = requests[id].intent.events;
    const rows = Array.from({ length: Math.floor(d * ms + 1e-8) + 1 }, (_, i) =>
      rig.sample(i / ms, stage5 || i % 4 === 0),
    );
    const expected = grid(rows),
      end = rig.sample(d),
      near = rig.sample(d - 0.001);
    const speed = Math.max(...Object.keys(end.p).map((n) => dist(end.p[n], near.p[n]) * 1000));
    assert.deepEqual({ ...rig.sample(d + 0.5), t: d }, end);
    const joins = segmentsOf(p)
      .slice(0, -1)
      .map((_, i) =>
        segmentsOf(p)
          .slice(0, i + 1)
          .reduce((a, b) => a + b.duration, 0),
      );
    const knots = stage5
      ? [
          ...new Set(
            [
              ...joins,
              ...events.flatMap((e) => [e.start, e.end]),
              ...(m.mechanics?.ops ?? []).flatMap((o) => [o.startTime, o.endTime]),
            ].map((t) => +t.toFixed(8)),
          ),
        ]
          .filter((t) => t > 0 && t < d)
          .sort((a, b) => a - b)
      : joins;
    const boundary = knots.map((t) => {
      const a = rig.sample(t - 0.0001),
        b = rig.sample(t),
        c = rig.sample(t + 0.0001);
      const values = Object.keys(a.p).map((n) => ({
        n,
        jump: dist(a.p[n], c.p[n]),
        inSpeed: dist(a.p[n], b.p[n]) * 1e4,
        outSpeed: dist(c.p[n], b.p[n]) * 1e4,
        dv: Math.hypot(...b.p[n].map((v, k) => (c.p[n][k] - 2 * v + a.p[n][k]) * 1e4)),
      }));
      return {
        t,
        ...(stage5
          ? {
              meanDv: values.reduce((sum, x) => sum + x.dv, 0) / values.length,
              fastest: values.reduce((x, y) => (x.inSpeed > y.inSpeed ? x : y)),
            }
          : {}),
        max: values.sort((a, b) => b.dv - a.dv)[0],
        jump: Math.max(...values.map((x) => x.jump)),
      };
    });
    const solved = solvedMetrics(m, rows, body);
    const waves = events
      .filter((e) => e.type === "wave")
      .flatMap((e) =>
        (e.side === "both" ? ["left", "right"] : [e.side]).map((s) => cycles(rows, s, e.start, e.end)),
      );
    const summary = (metrics[id] = {
      ...solved,
      speed,
      boundary,
      rotation: winding(rows),
      waves,
      notice: constraintNotice(m),
      duration: d,
      controller: controllerRates(m),
    });
    const posture = physical(expected, expected);
    summary.kneeFlips = [...posture.右.kneeFlips, ...posture.左.kneeFlips];
    summary.targets = events.map((e) => {
      const a = rig.sample(e.start, false),
        b = rig.sample(e.end, false),
        s = e.side === "left" ? "左" : "右";
      const delta = (n) =>
        new Vector3(...b.p[n])
          .sub(new Vector3(...a.p[n]))
          .applyQuaternion(new Quaternion(...a.q.全ての親).invert())
          .toArray();
      const target = {
        ...e,
        footDelta: delta(s + "足首D"),
        centerDelta: delta("センター"),
        wrist: b.p[s + "手首"][1] - b.p[s + "肩"][1],
        finger: b.p[s + "中指３"][1] - b.p[s + "肩"][1],
      };
      if (e.type === "arm" && ["raised", "forward"].includes(e.target)) {
        const n = e.target === "raised" ? "頭" : "上半身2",
          dir = s === "右" ? -1 : 1,
          leg = body.legs[s];
        const offset =
          n === "頭" ? new Vector3(dir * 0.57, -0.13, 0.29) : new Vector3(dir * 0.35, 0.16, 0.62);
        target.anchorError = offset
          .multiplyScalar(leg.upperArm + leg.forearm)
          .applyQuaternion(new Quaternion(...b.q[n]))
          .add(new Vector3(...b.p[n]))
          .distanceTo(new Vector3(...b.p[s + "手首"]));
      }
      if (e.type === "hold")
        target.holdDrift = Math.max(
          ...rows
            .filter((r) => r.t >= e.start && r.t <= e.end)
            .flatMap((r) => Object.keys(a.p).map((n) => dist(r.p[n], a.p[n]))),
        );
      return target;
    });
    if (!stage5 && ["manual", "primary", "mirror", "live3"].includes(id) && d >= 3.5) {
      const mirror = ["mirror", "live2"].includes(id);
      summary.primary = observe(rows, body, mirror ? "left" : "right", mirror ? -1 : 1);
      summary.primary.checks.stance &&= speed < 0.2 && !m.loop && d === 4;
    }
    if (!stage5 && ["manual", "primary", "live3"].includes(id) && d === 4) {
      const frozen = JSON.parse(gunzipSync(fs.readFileSync(root + "before.gz")));
      const ref = grid(frozen);
      if (id === "manual")
        metrics.before = {
          ...solvedMetrics(read("before.compiled"), frozen, body),
          primary: observe(frozen, body),
        };
      summary.vsFrozen = compare(ref, expected, rig.height);
    }
    if (stage5) {
      if (id.startsWith("before") || /^natural/.test(id)) {
        const original = JSON.parse(gunzipSync(fs.readFileSync(root + "solved/before" + d + ".gz")));
        const { position, heightPercent, rotation } = compare(grid(original), expected, rig.height);
        summary.vsFrozen = { position, heightPercent, rotation };
        if (id.startsWith("before")) assert.deepEqual(rows, original);
      }
      for (const e of events.filter((x) => x.type === "hold"))
        assert.ok(
          summary.targets.find((x) => x.start === e.start && x.type === "hold").holdDrift < 1e-6,
          id + " hold drift",
        );
      const start = rows.at(-1);
      summary.finish = Object.fromEntries(
        ["左", "右"].map((s) => [
          s,
          {
            wristHeight: start.p[s + "手首"][1] - start.p[s + "肩"][1],
            spread: Math.hypot(...[0, 2].map((k) => start.p[s + "手首"][k] - start.p[s + "腕"][k])),
          },
        ]),
      );
      summary.unintendedStops = Object.entries(solved.flags)
        .filter(([n]) => n.startsWith("nearStop"))
        .flatMap(([, v]) => v).length;
    }
    if (!id.startsWith("before")) {
      fs.writeFileSync(root + "solved/" + id + ".gz", gzipSync(JSON.stringify(rows)));
      save("solved/" + id + ".compiled", m);
    }
    const file = root + "vmd/" + id + ".vmd",
      bytes = VMDExporter.export(m, rig.player);
    fs.writeFileSync(file, bytes);
    const times = [
      ...joins.flatMap((t) => [t - 0.001, t, t + 0.001]),
      ...events.flatMap((e) => [e.start, e.end]),
      ...waves.flatMap((w) => w.extrema.map((e) => e.t)),
      ...solved.events.map((e) => e.seconds),
      d,
      ...[0.78, 0.07, 0.92, 0.15, 0.45, 0].map((f) => f * d),
    ];
    const poses = times.map((t) => rig.sample(t, false));
    const reopened = rig.load(store.getPlan(user.id, ids[id]).plan);
    assert.equal(reopened.duration, d);
    assert.equal(constraintNotice(reopened), summary.notice);
    for (const [i, t] of times.entries())
      assert.deepEqual(rig.sample(t, false), poses[i], id + " random seek");
    for (const a of expected) assert.deepEqual(rig.sample(a.t), a, id + " SQLite");
    const vmd = readVmd(id === "chain" ? root + "viewer.vmd" : file),
      last = vmd.reduce((m, v) => Math.max(m, v.frameNum), 0);
    const replay = rig.run(passage(vmd, 0, last)).slice(0, expected.length);
    const diff = compare(expected, replay, rig.height);
    assert.ok(diff.position.max < 1e-5 && diff.rotation.max < 1e-4, id + " VMD tolerance");
    if (summary.primary)
      assert.ok(Object.values(summary.primary.checks).every(Boolean), id + " primary checks");
    for (const w of waves) {
      const e = events.find(
        (x) =>
          x.type === "wave" &&
          (x.side === w.side || x.side === "both") &&
          w.extrema[0]?.t >= x.start &&
          w.extrema[0]?.t <= x.end,
      );
      assert.equal(w.cycles, e?.cycles, id + " wave count");
    }
    const contacts = ["右", "左"].every(
      (s) => JSON.stringify(contactEvents(expected, s)) === JSON.stringify(contactEvents(replay, s)),
    );
    assert.ok(contacts, id + " contacts");
    checks[id] = {
      poses: expected.length,
      seeks: times.length,
      extraMs: 1000 * (last / 30 - d),
      position: diff.position,
      rotation: diff.rotation,
      root: diff.rootRotation,
      hands: diff.hands,
      feet: diff.feet,
      fingers: diff.fingers,
      contacts,
      winding: winding(replay),
      sole: Math.max(
        ...expected.flatMap((r, i) => ["右", "左"].map((s) => Math.abs(r.sole[s] - replay[i].sole[s]))),
      ),
    };
    console.log(
      id,
      "yaw",
      summary.rotation.signed.toFixed(2),
      "waves",
      waves.map((w) => w.cycles),
      "join",
      boundary.map((j) => j.max.dv.toFixed(2)),
      "support",
      solved.minMargin.toFixed(3),
      "shoe",
      solved.stats120.shoeTravel.max.toFixed(4),
      "flags",
      Object.keys(solved.flags),
      "end",
      speed.toFixed(3),
      "VMD",
      contacts,
    );
    save("metrics", metrics);
    save("verification", checks);
  }
  store.close();
}
