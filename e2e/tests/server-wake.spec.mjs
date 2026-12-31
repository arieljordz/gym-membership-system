import { expect, signedInAs, submitSignIn, test } from "../helpers.mjs";

const WAKING = "The server is waking up. After a quiet time this can take a minute.";
const RETRYING = "Cannot reach the server. Trying again…";
const OFFLINE = "You are offline. The app continues when you are connected.";
const STOPPED = "The server could not be reached.";

const notices = (page) => page.locator(".app-notices");
const plan = (page) => page.getByRole("heading", { name: "Monthly Pass" });
const hostDown = (route) => route.fulfill({ status: 503, contentType: "text/html", body: "<h1>Service unavailable</h1>" });

/** Answers `path` with `handler` until `.stop()`, and counts the requests. */
const intercept = async (page, path, handler) => {
  let active = true;
  const seen = { count: 0, stop: () => (active = false) };
  await page.route(`**/api${path}`, (route) => {
    seen.count += 1;
    return active ? handler(route) : route.continue();
  });
  return seen;
};

test.beforeEach(({ page }) => page.clock.install());

test("a fast server shows no message", async ({ page }) => {
  await page.goto("/");
  await expect(plan(page)).toBeVisible();
  await page.clock.runFor(10_000);
  await expect(notices(page)).toBeEmpty();
});

test("a slow server shows the waking message, then the data", async ({ page }) => {
  let release;
  const released = new Promise((resolve) => (release = resolve));
  const plans = await intercept(page, "/plans", async (route) => {
    await released;
    await route.continue();
  });
  await page.goto("/");
  await expect.poll(() => plans.count).toBe(1);
  await page.clock.runFor(2000);
  await expect(notices(page)).toBeEmpty();
  await page.clock.runFor(2500);
  await expect(notices(page)).toHaveText(WAKING);
  release();
  await expect(plan(page)).toBeVisible();
  await expect(notices(page)).toBeEmpty();
});

test("the sign-in page recovers from a failure without a refresh", async ({ page }) => {
  const health = await intercept(page, "/health", hostDown);
  await page.goto("/login");
  await expect(page.getByRole("status").filter({ hasText: RETRYING })).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill("typed@example.com");
  health.stop();
  await page.clock.runFor(1000);
  await expect(notices(page)).toBeEmpty();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue("typed@example.com");
});

test("sending a form is never repeated", async ({ page }) => {
  const login = await intercept(page, "/auth/login", hostDown);
  await page.goto("/login");
  await submitSignIn(page, { email: "a@example.com", password: "Passw0rd123" });
  await expect(page.getByRole("alert")).toContainText("503");
  await page.clock.runFor(60_000);
  expect(login.count).toBe(1);
});

test("a 404 keeps its own message and is not retried", async ({ page }) => {
  const plans = await intercept(page, "/plans", (route) => route.fulfill({ status: 404, json: { success: false } }));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Couldn't load the plans" })).toBeVisible();
  const { count } = plans;
  await page.clock.runFor(60_000);
  expect(plans.count).toBe(count);
  await expect(notices(page)).toBeEmpty();
});

test("an ended session goes to sign-in without a message", async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seen")) localStorage.setItem("accessToken", "not-a-token");
    sessionStorage.setItem("seen", "1");
  });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  await page.clock.runFor(10_000);
  await expect(notices(page)).toBeEmpty();
});

test("the offline message takes priority, and the data loads when connected", async ({ page, context }) => {
  const plans = await intercept(page, "/plans", hostDown);
  await page.goto("/");
  await expect(notices(page)).toHaveText(RETRYING);
  await context.setOffline(true);
  await expect(notices(page)).toHaveText(OFFLINE);
  plans.stop();
  await context.setOffline(false);
  await page.clock.runFor(8000);
  await expect(plan(page)).toBeVisible();
  await expect(notices(page)).toBeEmpty();
});

test("after the last retry, Try again loads the data", async ({ page }) => {
  const plans = await intercept(page, "/plans", hostDown);
  await page.goto("/");
  await expect(notices(page)).toHaveText(RETRYING);
  await expect(async () => {
    await page.clock.runFor(8000);
    await expect(notices(page)).toContainText(STOPPED, { timeout: 100 });
  }).toPass({ intervals: [0] });
  expect(plans.count).toBe(13); // the first try and 12 retries
  await page.clock.runFor(60_000);
  expect(plans.count).toBe(13);
  plans.stop();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(plan(page)).toBeVisible();
  await expect(notices(page)).toBeEmpty();
});

test.describe("signed in", () => {
  test.use({ storageState: signedInAs("member") });

  test("the member stays signed in while the server wakes up", async ({ page }) => {
    const me = await intercept(page, "/users/me", hostDown);
    await page.goto("/dashboard");
    await expect(notices(page)).toHaveText(RETRYING);
    me.stop();
    await page.clock.runFor(1000);
    await expect(page.getByRole("heading", { name: /^Hi, / })).toBeVisible();
    await expect(page).toHaveURL("/dashboard");
    await expect(notices(page)).toBeEmpty();
  });
});
