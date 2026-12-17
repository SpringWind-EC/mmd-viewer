import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { buildApp } from "../src/app.js";
import { generateWithOpenAI } from "../src/generation.js";
import { openSqliteStore } from "../src/sqlite-store.js";

function mockOpenAI(t: TestContext, reply: () => Response) {
  const { OPENAI_API_KEY, OPENAI_MODEL } = process.env;
  t.after(() => {
    for (const [name, value] of Object.entries({ OPENAI_API_KEY, OPENAI_MODEL })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  process.env.OPENAI_API_KEY = "offline-test";
  delete process.env.OPENAI_MODEL;
  return t.mock.method(globalThis, "fetch", () => reply());
}

function completed(value: unknown) {
  return Response.json({
    status: "completed",
    output: [
      { type: "reasoning", summary: [] },
      { type: "message", content: [{ type: "output_text", text: JSON.stringify(value) }] },
    ],
  });
}

async function signedInApp(t: TestContext) {
  const store = openSqliteStore(":memory:");
  const app = await buildApp(store);
  t.after(async () => {
    await app.close();
    store.close();
  });
  const registration = await app.inject({
    method: "POST", url: "/api/auth/register",
    payload: { email: "motion@example.com", password: "offline-test-password" },
  });
  const cookie = (registration.headers["set-cookie"] as string).split(";")[0];
  return (kind: "plan" | "motion", prompt: string) => app.inject({
    method: "POST", url: `/api/generate/${kind}`, headers: { cookie }, payload: { prompt },
  });
}

test("no key means no requests, even for a signed-in user", async (t) => {
  const network = mockOpenAI(t, () => Response.error());
  process.env.OPENAI_API_KEY = " ";
  const submit = await signedInApp(t);
  assert.equal((await submit("plan", "wave")).statusCode, 503);
  assert.equal((await submit("motion", "wave")).statusCode, 503);
  assert.equal(network.mock.callCount(), 0);
});

test("plan generation uses strict operator schemas, strips nulls and validates timing", async (t) => {
  const turn = { type: "turn_body", yaw: 60, from: 0, continuous: true, startTime: 0, endTime: 1 };
  const program = {
    duration: 2, loop: false, holdFinalPose: true, continuePrevious: null,
    operators: [turn, { type: "look", target: "viewer", intensity: null, startTime: 1, endTime: null }],
  };
  const network = mockOpenAI(t, () => completed(program));
  const submit = await signedInApp(t);
  const prompt = "A small clockwise turn followed by eye contact";
  const result = await submit("plan", prompt);
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.json().plan, {
    duration: 2, loop: false, holdFinalPose: true,
    operators: [turn, { type: "look", target: "viewer", startTime: 1 }],
  });
  assert.equal(network.mock.callCount(), 1);
  const [url, options] = network.mock.calls[0].arguments;
  assert.equal(url, "https://api.openai.com/v1/responses");
  assert.equal(options?.method, "POST");
  assert.equal(new Headers(options?.headers).get("Authorization"), "Bearer offline-test");
  const request = JSON.parse(String(options?.body));
  assert.equal(request.model, "gpt-6-luna");
  assert.equal(request.store, false);
  assert.equal(request.input, prompt);
  assert.ok(!request.instructions.includes(prompt));
  assert.equal(request.text.format.type, "json_schema");
  assert.equal(request.text.format.strict, true);
  const schema = request.text.format.schema;
  assert.deepEqual(schema.required, Object.keys(schema.properties));
  const variants = schema.properties.operators.items.anyOf;
  assert.ok(variants.some((item: { properties: { type: { const: string } } }) =>
    item.properties.type.const === "turn_body"));
  for (const variant of variants) {
    assert.equal(variant.additionalProperties, false);
    assert.deepEqual(variant.required, Object.keys(variant.properties));
  }
  assert.doesNotMatch(JSON.stringify(schema), /"oneOf"|"prefixItems"/);
  turn.endTime = 3;
  assert.equal((await submit("plan", prompt)).statusCode, 502);
});

test("raw motion sends the control bones and rejects unknown bones", async (t) => {
  const motion = {
    duration: 1, loop: false,
    keyframes: [
      { time: 0, bones: { "首": [0, 0, 0, 1] } },
      { time: 1, bones: { "首": [0, 0.1, 0, 0.995] } },
    ],
  };
  const network = mockOpenAI(t, () => completed(motion));
  process.env.OPENAI_MODEL = "offline-test-model";
  const submit = await signedInApp(t);
  const result = await submit("motion", "turn neck");
  assert.equal(result.statusCode, 200);
  assert.deepEqual(JSON.parse(result.json().text), motion);
  const request = JSON.parse(String(network.mock.calls[0].arguments[1]?.body));
  assert.equal(request.model, "offline-test-model");
  assert.equal(request.text.format.type, "json_object");
  assert.match(request.instructions, /左手首/);
  assert.doesNotMatch(request.instructions, /\$\{boneText\}|\$\{prompt\}/);
  Object.assign(motion.keyframes[0].bones, { unknown: [0, 0, 0, 1] });
  assert.equal((await submit("motion", "turn neck")).statusCode, 502);
});

test("HTTP errors, partial completions, refusals and malformed JSON never retry", async (t) => {
  const replies = [
    new Response("private provider error", { status: 401 }),
    Response.json({ status: "incomplete", output: [] }),
    Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "refusal" }] }] }),
    Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "{" }] }] }),
  ];
  const network = mockOpenAI(t, () => replies.shift()!);
  for (let i = 1; i <= 4; i++) {
    await assert.rejects(generateWithOpenAI("plan", "wave"), (error: Error) =>
      !error.message.includes("private provider error"));
    assert.equal(network.mock.callCount(), i);
  }
});
