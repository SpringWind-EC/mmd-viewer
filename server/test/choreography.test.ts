import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "../src/app.js";
import { choreographyResponseSchema } from "../src/generation.js";
import { openSqliteStore } from "../src/sqlite-store.js";
import { planSchema } from "../src/plan-schema.js";

const output = {
  result: {
    initial: "new",
    frame: "character",
    duration: 2,
    style: "gentle",
    isolation: "wrist",
    stop: "soft",
    intensity: null,
    preparation: null,
    followThrough: null,
    feet: "planted",
    finish: "hold",
    events: [{ type: "wave", side: "right", cycles: 3, amplitude: null, start: 0, end: 2 }],
  },
};
const auth = { email: "motion@example.test", password: "local-tests-only" };
test("strict choreography schema closes every object and retains nullable bounds and action variants", () => {
  const schema = JSON.parse(JSON.stringify(choreographyResponseSchema));
  function check(x: any) {
    if (!x || typeof x !== "object") return;
    assert.ok(!x.oneOf && !x.prefixItems);
    if (x.properties) {
      assert.equal(x.additionalProperties, false);
      assert.deepEqual(x.required, Object.keys(x.properties));
    }
    Object.values(x).forEach(check);
  }
  check(schema);
  const intent = schema.properties.result.anyOf[0].properties;
  assert.equal(intent.events.maxItems, 40);
  const wave = intent.events.items.anyOf.find((e: any) => e.properties.type.const === "wave").properties;
  assert.equal(wave.cycles.maximum, 5);
  assert.equal(wave.cycles.type, "integer");
  assert.equal(wave.amplitude.anyOf[1].type, "null");
});

test("generation sends only bounded context and translates strict output without a real key", async (t) => {
  const key = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "offline";
  const network = t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }],
    }),
  );
  const store = openSqliteStore(":memory:");
  const app = await buildApp(store);
  t.after(async () => {
    await app.close();
    store.close();
    if (key === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = key;
  });
  const r = await app.inject({ method: "POST", url: "/api/auth/register", payload: auth });
  const cookie = String(r.headers["set-cookie"]).split(";")[0];
  const zero = { right: 0, up: 0, forward: 0 };
  const prior = {
    heading: -90,
    segments: 2,
    hands: { left: "relaxed", right: "raised" },
    feet: { left: zero, right: zero },
    center: zero,
  };
  const payload = { format: "choreography", prompt: "Move only my right wrist three times.", prior };
  const res = await app.inject({ method: "POST", url: "/api/generate/plan", headers: { cookie }, payload });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().plan.operators.length, 7);
  assert.equal(res.json().plan.continuePrevious, false);
  assert.equal(res.json().intent.intensity, undefined);
  const body = JSON.parse(String(network.mock.calls[0].arguments[1]?.body));
  assert.deepEqual(body.text.format.schema, choreographyResponseSchema);
  assert.equal(body.text.format.strict, true);
  assert.deepEqual(JSON.parse(body.input), { request: payload.prompt, prior });
  const extra = await app.inject({
    method: "POST",
    url: "/api/generate/plan",
    headers: { cookie },
    payload: { ...payload, prior: { ...prior, operators: [] } },
  });
  assert.equal(extra.statusCode, 400);
  assert.equal(network.mock.callCount(), 1);
});

test("UTF-8 transport and schema limits stay distinct on generate, create and update", async (t) => {
  const store = openSqliteStore(":memory:");
  let calls = 0;
  const app = await buildApp(store, async () => {
    calls++;
    return JSON.stringify(output);
  });
  t.after(async () => {
    await app.close();
    store.close();
  });
  const r = await app.inject({ method: "POST", url: "/api/auth/register", payload: auth });
  const headers = {
    cookie: String(r.headers["set-cookie"]).split(";")[0],
    "content-type": "application/json",
  };
  const url = "/api/generate/plan";
  const prompt = { prompt: '舞"\\'.repeat(665) + "12345", format: "choreography" };
  assert.equal(prompt.prompt.length, 2000);
  const segment = (i: number, n = 100) => ({
    duration: 5,
    continuePrevious: i > 0,
    operators: Array.from({ length: n }, (_, j) => ({
      type: "pose_wrist",
      side: j % 2 ? "left" : "right",
      tilt: j % 4 ? 10 : -10,
      startTime: j * 0.05,
      endTime: (j + 2) * 0.05,
    }))
      .slice(0, n)
      .map((o) => ({ ...o, endTime: Math.min(o.endTime, 5) })),
  });
  const chain = { segments: Array.from({ length: 64 }, (_, i) => segment(i, 44)) };
  assert.ok(planSchema.safeParse(chain).success);
  assert.ok(planSchema.safeParse(segment(0)).success);
  assert.ok(!planSchema.safeParse(segment(0, 101)).success);
  assert.ok(!planSchema.safeParse({ segments: [...chain.segments, segment(64)] }).success);
  const fixture = { title: '舞 "wave" \\'.repeat(8), plan: chain };
  const bytes = (x: unknown) => Buffer.byteLength(JSON.stringify(x));
  const pad = (x: unknown, n: number) => JSON.stringify(x) + " ".repeat(n - bytes(x));
  let id = "";
  const measurements = [];
  for (const [name, method, input] of [
    ["generation", "POST", prompt],
    ["create", "POST", fixture],
    ["update", "PUT", fixture],
  ] as const) {
    for (const size of [299999, 300000, 300001]) {
      const payload = pad(input, size);
      assert.equal(Buffer.byteLength(payload), size);
      const path = name === "generation" ? url : "/api/plans" + (method === "PUT" ? "/" + id : "");
      const result = await app.inject({ method, url: path, headers, payload });
      const status = result.statusCode;
      measurements.push({
        name,
        size,
        unpadded: bytes(input),
        status,
        responseBytes: Buffer.byteLength(result.body),
      });
      assert.equal(status, size > 300000 ? 413 : name === "create" ? 201 : 200);
      if (status === 413) assert.match(result.json().error, /300,000 UTF-8/);
      if (status === 201) id = result.json().plan.id;
    }
  }
  for (const text of ["   ", prompt.prompt + "!"]) {
    assert.equal(
      (await app.inject({ method: "POST", url, headers, payload: { prompt: text } })).statusCode,
      400,
    );
  }
  assert.equal(calls, 2);
  assert.equal((await app.inject({ method: "POST", url, headers, payload: prompt })).statusCode, 429);
  const bad = {
    title: "broken",
    plan: { segments: [segment(0), { ...segment(1), continuePrevious: false }, segment(2)] },
  };
  for (const method of ["POST", "PUT"] as const)
    assert.equal(
      (
        await app.inject({
          method,
          url: "/api/plans" + (method === "PUT" ? "/" + id : ""),
          headers,
          payload: bad,
        })
      ).statusCode,
      400,
    );
  const plans = (await app.inject({ method: "GET", url: "/api/plans", headers })).json().plans;
  assert.equal(plans.length, 2);
  assert.deepEqual(plans[0].plan, chain);
  assert.deepEqual(plans[1].plan, chain);
  console.log("UTF8", JSON.stringify(measurements));
});

test("provider failure and unsupported intent have safe distinct errors", async (t) => {
  const store = openSqliteStore(":memory:");
  const app = await buildApp(store, async (_, prompt) => {
    if (prompt === "timeout") throw new DOMException("private", "TimeoutError");
    if (prompt === "failure") throw Error("private");
    if (prompt === "unsupported") return JSON.stringify({ result: { unsupported: "target" } });
    return prompt === "json" ? "{" : "{}";
  });
  t.after(async () => {
    await app.close();
    store.close();
  });
  const r = await app.inject({ method: "POST", url: "/api/auth/register", payload: auth });
  const headers = { cookie: String(r.headers["set-cookie"]).split(";")[0] };
  for (const [prompt, status] of [
    ["timeout", 504],
    ["failure", 502],
    ["json", 502],
    ["shape", 422],
    ["unsupported", 422],
  ] as const) {
    const res = await app.inject({
      method: "POST",
      url: "/api/generate/plan",
      headers,
      payload: { prompt, format: "choreography" },
    });
    assert.equal(res.statusCode, status);
    assert.doesNotMatch(res.body, /private/);
    assert.equal(res.json().plan, undefined);
  }
});
