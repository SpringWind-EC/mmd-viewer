import { createServer } from "vite";
import { createRequire } from "node:module";
import { buildApp } from "../../server/src/app.ts";
import { openSqliteStore } from "../../server/src/sqlite-store.ts";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";

export function browserTools() {
  const require = createRequire(import.meta.url);
  try {
    return require("playwright");
  } catch {
    return require(
      homedir() + "/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright",
    );
  }
}
export async function studio(generate, run, db = ":memory:") {
  const store = openSqliteStore(db);
  const app = await buildApp(store, generate);
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  const server = await createServer({
    server: { port: 5264, host: "127.0.0.1", hmr: false, watch: null, proxy: { "/api": address } },
  });
  let browser, chrome;
  try {
    await server.listen();
    const url = server.resolvedUrls.local[0];
    chrome = await browserTools().chromium.launchServer({
      host: "127.0.0.1",
      channel: "chrome",
      args: ["--enable-unsafe-swiftshader"],
    });
    browser = await browserTools().chromium.connect(chrome.wsEndpoint());
    const context = await browser.newContext({ viewport: { width: 1320, height: 850 } });
    const response = await context.request.post(url + "api/auth/register", {
      data: { email: randomUUID() + "@example.test", password: randomUUID() },
    });
    if (response.status() !== 201) throw Error("Isolated registration failed");
    const page = await context.newPage();
    page.on("pageerror", (e) => console.error(e.message));
    await page.goto(url + "MMD");
    await ready(page);
    await run({ page, context, url, store });
    await context.close();
  } finally {
    await browser?.close();
    // Chrome on Windows can hang on exit after the large raw VMD paste.
    // This is the disposable headless instance launched for this test alone.
    if (chrome) {
      const child = chrome.process();
      if (child.exitCode === null) child.kill();
      await chrome.close();
    }
    server.httpServer?.closeAllConnections();
    app.server.closeAllConnections();
    await server.close();
    await app.close();
    store.close();
  }
}
export async function ready(page) {
  await page.waitForSelector("[data-model=mannequin]", { timeout: 60000 });
}
export async function manual(page, p) {
  await page.locator("#motion-json").fill(JSON.stringify(p));
  await page.getByText("Apply JSON Motion").click();
}
export async function duration(page, d) {
  await page.waitForFunction((d) => window.__mmdQaDuration?.() === d, d, { timeout: 10000 });
}
