import assert from "node:assert/strict";
import { mkdtempSync, rmdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { buildApp } from "../src/app.js";
import { openSqliteStore } from "../src/sqlite-store.js";

test("accounts own their plans and sessions expire on logout", async () => {
  const store = openSqliteStore(":memory:");
  const generatedPlan = { duration: 2, operators: [{ type: "look", target: "viewer" }] };
  const app = await buildApp(store, async () => JSON.stringify(generatedPlan));
  try {
    async function register(email: string) {
      const response = await app.inject({ method: "POST", url: "/api/auth/register", payload: { email, password: "strong-password-123" } });
      assert.equal(response.statusCode, 201);
      assert.equal(response.json().user.email, email);
      assert.equal(response.json().user.passwordHash, undefined);
      const cookie = response.headers["set-cookie"];
      assert.equal(typeof cookie, "string");
      assert.match(cookie as string, /HttpOnly/);
      return (cookie as string).split(";")[0];
    }

    const alice = await register("alice@example.com");
    const bob = await register("bob@example.com");
    const nicknameUpdate = await app.inject({ method: "PATCH", url: "/api/auth/profile", headers: { cookie: alice }, payload: { nickname: "  Motion Maker  " } });
    assert.equal(nicknameUpdate.statusCode, 200);
    assert.equal(nicknameUpdate.json().user.nickname, "Motion Maker");
    const nicknameMe = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: alice } });
    assert.equal(nicknameMe.json().user.nickname, "Motion Maker");
    const badNickname = await app.inject({ method: "PATCH", url: "/api/auth/profile", headers: { cookie: alice }, payload: { nickname: "  " } });
    assert.equal(badNickname.statusCode, 400);
    const anonymousNickname = await app.inject({ method: "PATCH", url: "/api/auth/profile", payload: { nickname: "Visitor" } });
    assert.equal(anonymousNickname.statusCode, 401);
    const plan = { duration: 2, actions: [{ type: "neutral" }] };
    const created = await app.inject({ method: "POST", url: "/api/plans", headers: { cookie: alice }, payload: { title: "Wave", plan } });
    assert.equal(created.statusCode, 201);
    const id = created.json().plan.id as string;

    const bobList = await app.inject({ method: "GET", url: "/api/plans", headers: { cookie: bob } });
    assert.deepEqual(bobList.json().plans, []);
    for (const method of ["GET", "PUT", "DELETE"] as const) {
      const response = await app.inject({ method, url: `/api/plans/${id}`, headers: { cookie: bob }, payload: method === "PUT" ? { title: "Stolen", plan } : undefined });
      assert.equal(response.statusCode, 404);
    }

    const updated = await app.inject({ method: "PUT", url: `/api/plans/${id}`, headers: { cookie: alice }, payload: { title: "New title", plan } });
    assert.equal(updated.statusCode, 200);
    assert.equal(updated.json().plan.title, "New title");

    const invalid = await app.inject({ method: "POST", url: "/api/plans", headers: { cookie: alice }, payload: { title: "Bad", plan: { duration: 2, actions: [{ type: "unknown" }] } } });
    assert.equal(invalid.statusCode, 400);

    const generated = await app.inject({ method: "POST", url: "/api/generate/plan", headers: { cookie: alice }, payload: { prompt: "wave" } });
    assert.equal(generated.statusCode, 200);
    assert.deepEqual(generated.json(), { plan: generatedPlan });

    const rawMotion = await app.inject({ method: "POST", url: "/api/generate/motion", headers: { cookie: alice }, payload: { prompt: "wave" } });
    assert.equal(rawMotion.statusCode, 200);
    assert.equal(rawMotion.json().text, JSON.stringify(generatedPlan));

    const logout = await app.inject({ method: "POST", url: "/api/auth/logout", headers: { cookie: alice } });
    assert.equal(logout.statusCode, 200);
    const afterLogout = await app.inject({ method: "GET", url: "/api/plans", headers: { cookie: alice } });
    assert.equal(afterLogout.statusCode, 401);
  } finally {
    await app.close();
    store.close();
  }
});

test("invalid generated plans are rejected instead of replaced with a fallback motion", async () => {
  const store = openSqliteStore(":memory:");
  const outputs: Record<string, string> = {
    malformed: "Here is your plan: {}",
    empty: JSON.stringify({ duration: 2, operators: [] }),
    unknown: JSON.stringify({ duration: 2, operators: [{ type: "teleport" }] }),
    timing: JSON.stringify({ duration: 2, operators: [{ type: "look", target: "viewer", startTime: 2 }] }),
    unsupported: JSON.stringify({ duration: 2, operators: [{ type: "oscillate", effector: "right_foot", axis: "horizontal" }] }),
  };
  const app = await buildApp(store, async (_kind, prompt) => outputs[prompt]);
  try {
    const register = await app.inject({
      method: "POST", url: "/api/auth/register",
      payload: { email: "generator@example.com", password: "strong-password-123" },
    });
    const cookie = (register.headers["set-cookie"] as string).split(";")[0];

    for (const prompt of Object.keys(outputs)) {
      const response = await app.inject({
        method: "POST", url: "/api/generate/plan", headers: { cookie }, payload: { prompt },
      });
      assert.equal(response.statusCode, 502, prompt);
      assert.match(response.json().error, /invalid motion plan/i);
      assert.equal(response.json().plan, undefined);
    }
  } finally {
    await app.close();
    store.close();
  }
});

test("operator plans survive reopening the database", () => {
  const directory = mkdtempSync(join(tmpdir(), "mmd-viewer-test-"));
  const file = join(directory, "plans.sqlite");
  const plan = { duration: 2, operators: [{ type: "look", target: "viewer" }] };
  const first = openSqliteStore(file);
  let firstClosed = false;
  let second: ReturnType<typeof openSqliteStore> | undefined;
  try {
    const user = first.createUser("saved@example.com", "hash");
    assert.ok(user);
    const saved = first.createPlan(user.id, "Look at camera", plan);
    first.close();
    firstClosed = true;
    second = openSqliteStore(file);
    assert.deepEqual(second.getPlan(user.id, saved.id)?.plan, plan);
  } finally {
    if (second) second.close();
    if (!firstClosed) first.close();
    unlinkSync(file);
    rmdirSync(directory);
  }
});

test("existing accounts gain a nickname column when the database opens", () => {
  const directory = mkdtempSync(join(tmpdir(), "mmd-viewer-legacy-"));
  const file = join(directory, "legacy.sqlite");
  const legacy = new DatabaseSync(file);
  legacy.exec("CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TEXT NOT NULL)");
  legacy.prepare("INSERT INTO users VALUES (?, ?, ?, ?)").run("legacy-user", "legacy@example.com", "hash", new Date().toISOString());
  legacy.close();
  const store = openSqliteStore(file);
  try {
    assert.equal(store.findUserByEmail("legacy@example.com")?.nickname, "");
    assert.equal(store.updateNickname("legacy-user", "Legacy Artist")?.nickname, "Legacy Artist");
  } finally {
    store.close();
    unlinkSync(file);
    rmdirSync(directory);
  }
});

test("generated reach plans can be saved and invalid reach targets are rejected", async () => {
  const store = openSqliteStore(":memory:");
  const plan = {
    duration: 2.5,
    operators: [{
      type: "reach",
      effector: "right_hand",
      anchor: "head",
      offset: { right: 0.18, up: -0.08, forward: 0.18 },
    }],
  };
  const app = await buildApp(store, async () => JSON.stringify(plan));
  try {
    const register = await app.inject({
      method: "POST", url: "/api/auth/register",
      payload: { email: "reach@example.com", password: "strong-password-123" },
    });
    const cookie = (register.headers["set-cookie"] as string).split(";")[0];
    const headers = { cookie };
    const generated = await app.inject({ method: "POST", url: "/api/generate/plan", headers, payload: { prompt: "right hand near face" } });
    assert.equal(generated.statusCode, 200);
    assert.deepEqual(generated.json().plan, plan);

    const saved = await app.inject({ method: "POST", url: "/api/plans", headers, payload: { title: "Near face", plan } });
    assert.equal(saved.statusCode, 201);
    const loaded = await app.inject({ method: "GET", url: `/api/plans/${saved.json().plan.id}`, headers });
    assert.deepEqual(loaded.json().plan.plan, plan);

    const invalid = {
      ...plan,
      operators: [{ ...plan.operators[0], offset: { right: 3, up: 0, forward: 0 } }],
    };
    const rejected = await app.inject({ method: "POST", url: "/api/plans", headers, payload: { title: "Bad reach", plan: invalid } });
    assert.equal(rejected.statusCode, 400);
    const crossing = {
      ...plan,
      operators: [{ ...plan.operators[0], offset: { right: -0.2, up: 0, forward: -0.2 } }],
    };
    const crossingResponse = await app.inject({ method: "POST", url: "/api/plans", headers, payload: { title: "Crossing reach", plan: crossing } });
    assert.equal(crossingResponse.statusCode, 400);
  } finally {
    await app.close();
    store.close();
  }
});

test("a short choreography prompt expands under independent response and storage budgets", async (t) => {
  const store = openSqliteStore(":memory:");
  const events = Array.from({ length: 12 }, (_, i) => ({
    type: "wave", side: "both", cycles: 5, start: i * 2, end: (i + 1) * 2,
  }));
  const result = {
    initial: "new", duration: 24, style: "natural", isolation: "wrist",
    feet: "free", stop: "soft", frame: "character", finish: "hold", events,
  };
  const app = await buildApp(store, async () => JSON.stringify({ result }));
  t.after(async () => { await app.close(); store.close(); });
  const r = await app.inject({
    method: "POST", url: "/api/auth/register",
    payload: { email: "expansion@example.test", password: "only-offline-test" },
  });
  const headers = { cookie: String(r.headers["set-cookie"]).split(";")[0] };
  const payload = { format: "choreography", prompt: "Both wrists, 60 cycles in 24 seconds." };
  const generated = await app.inject({ method: "POST", url: "/api/generate/plan", headers, payload });
  assert.equal(generated.statusCode, 200);
  const plan = generated.json().plan;
  assert.equal(plan.segments.length, 6);
  assert.equal(plan.segments.flatMap((p: {operators: unknown[]}) => p.operators).length, 264);
  const save = { title: '双手 "60" \\ test', plan };
  const persisted = await app.inject({ method: "POST", url: "/api/plans", headers, payload: save });
  assert.equal(persisted.statusCode, 201);
  assert.deepEqual(persisted.json().plan.plan, plan);
  console.log("Expansion bytes", Buffer.byteLength(JSON.stringify(payload)), Buffer.byteLength(generated.body), Buffer.byteLength(JSON.stringify(save)));
});
