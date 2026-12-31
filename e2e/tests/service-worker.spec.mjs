import fs from "node:fs";
import http from "node:http";
import { expect, signedInAs, test as base } from "../helpers.mjs";
import { PORT } from "../settings.mjs";

/**
 * The app on its own address, passed on to the real server, so that a test can
 * stop it (`site.stop()`) or give it a new version (`site.release()`).
 */
const test = base.extend({
  site: async ({}, use) => {
    let newVersion = false;
    const server = http.createServer((req, res) => {
      const headers = { ...req.headers };
      delete headers["accept-encoding"];
      delete headers["if-none-match"]; // always send the file, it may be changed below
      delete headers["if-modified-since"];
      const passOn = http.request({ port: PORT, host: "localhost", path: req.url, method: req.method, headers }, async (answer) => {
        const chunks = [];
        for await (const chunk of answer) chunks.push(chunk);
        let body = Buffer.concat(chunks);
        if (newVersion && req.url === "/sw.js") body = Buffer.from(String(body).replace('"version":"', '"version":"new-'));
        if (newVersion && req.url === "/") body = Buffer.from(String(body).replace("<title>", "<title>New "));
        const { "content-length": _, "transfer-encoding": __, etag, ...rest } = answer.headers;
        res.writeHead(answer.statusCode, rest).end(body);
      });
      passOn.on("error", () => res.destroy());
      req.pipe(passOn);
    });
    const listen = (port) => new Promise((resolve) => server.listen(port, "localhost", resolve));
    await listen(0);
    const { port } = server.address();
    const stop = () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      });
    await use({ url: `http://localhost:${port}`, stop, start: () => listen(port), release: () => (newVersion = true) });
    if (server.listening) await stop();
  },
});

test.use({ serviceWorkers: "allow" });

const notices = (page) => page.locator(".app-notices");
const plan = (page) => page.getByRole("heading", { name: "Monthly Pass" });

const firstVisit = async (page, url) => {
  await page.goto(url);
  // Resolves once the worker is active, so the whole app is cached.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
};

test("the app opens on a second visit while the server is stopped, and continues when it's back", async ({ page, site }) => {
  await firstVisit(page, site.url);
  await site.stop();

  await page.goto(`${site.url}/login`);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await expect(notices(page)).toHaveText("Cannot reach the server. Trying again…");

  await page.goto(site.url);
  await expect(page.getByRole("link", { name: "Join now" }).first()).toBeVisible();
  await expect(notices(page)).toHaveText("Cannot reach the server. Trying again…");
  await site.start();
  await expect(plan(page)).toBeVisible({ timeout: 15_000 });
  await expect(notices(page)).toBeEmpty();
});

test("a new version waits for the visitor to reload", async ({ page, site }) => {
  await firstVisit(page, site.url);
  await expect(notices(page)).toBeEmpty();
  site.release();

  await page.goto(`${site.url}/login`);
  await expect(page).toHaveTitle("FitZone Gym"); // still the version from the cache
  await expect(notices(page)).toContainText("A new version is ready");
  await page.getByRole("button", { name: "Reload" }).click();
  await expect(page).toHaveTitle("New FitZone Gym");
  await expect(notices(page)).toBeEmpty();
  const caches = await page.evaluate(() => window.caches.keys());
  expect(caches.filter((name) => name.startsWith("fitzone-shell-"))).toEqual([expect.stringContaining("shell-new-")]);
});

test("a member's saved QR pass still opens while the server is stopped", async ({ page, context, site }) => {
  const { origins } = JSON.parse(fs.readFileSync(signedInAs("member"), "utf8"));
  await context.addInitScript((items) => items.forEach((i) => localStorage.setItem(i.name, i.value)), origins[0].localStorage);
  await firstVisit(page, site.url);
  await page.goto(`${site.url}/dashboard`); // saves the answers for offline use
  await expect(page.getByRole("heading", { name: /^Hi, / })).toBeVisible();
  await page.goto(`${site.url}/membership`);
  const pass = page.getByRole("region", { name: "Membership pass" });
  await expect(pass).toContainText("John Doe");

  await site.stop();
  await page.goto(`${site.url}/dashboard`);
  await expect(page.getByRole("heading", { name: /^Hi, / })).toBeVisible();
  await page.goto(`${site.url}/membership`);
  await expect(pass).toContainText("John Doe");

  // The message sits above the page, next to the sidebar, and covers nothing.
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    await expect(notices(page)).toHaveText("Cannot reach the server. Trying again…");
    const notice = await notices(page).boundingBox();
    const topbar = await page.locator(".topbar").boundingBox();
    expect(notice.x).toBe(topbar.x);
    expect(notice.y + notice.height).toBeLessThanOrEqual(topbar.y + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});
