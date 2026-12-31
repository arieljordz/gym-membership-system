import { expect, signedInAs, test } from "../helpers.mjs";

const installButton = (page) => page.getByRole("button", { name: "Install app" });

// Chromium decides by itself when to offer installing, so the tests stand in for it.
const offerInstall = (page, outcome) =>
  page.evaluate((outcome) => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = async () => {
      window.installPrompts = (window.installPrompts || 0) + 1;
    };
    event.userChoice = Promise.resolve({ outcome });
    window.dispatchEvent(event);
  }, outcome);

const expectNoSidewaysScroll = async (page) => {
  const { content, screen } = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    screen: document.documentElement.clientWidth,
  }));
  expect(content).toBeLessThanOrEqual(screen);
};

test("the install button opens the browser's install dialog", async ({ page }) => {
  await page.goto("/");
  await expect(installButton(page)).toBeVisible();
  await offerInstall(page, "accepted");
  await installButton(page).click();
  await expect(page.getByText("FitZone installed")).toBeVisible();
  expect(await page.evaluate(() => window.installPrompts)).toBe(1);
});

test("after the install dialog is dismissed, the button explains the steps", async ({ page }) => {
  await page.goto("/");
  await expect(installButton(page)).toBeVisible();
  await offerInstall(page, "dismissed");
  await installButton(page).click();
  expect(await page.evaluate(() => window.installPrompts)).toBe(1);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await installButton(page).click();
  await expect(page.getByRole("dialog", { name: "Install FitZone" })).toContainText("Chrome or Edge");
});

test("the button is hidden inside the installed app", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Join now" }).first()).toBeVisible();
  await expect(installButton(page)).toHaveCount(0);
});

test.describe("on an iPhone", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  });

  test("the button explains Add to Home Screen", async ({ page }) => {
    await page.goto("/");
    await installButton(page).click();
    await expect(page.getByRole("dialog", { name: "Install FitZone" })).toContainText("Add to Home Screen");
  });
});

test.describe("on a small phone", () => {
  test.use({ storageState: signedInAs("member"), viewport: { width: 320, height: 720 } });

  test("the button fits in the top bar and on the home page", async ({ page, openAs }, testInfo) => {
    await page.goto("/dashboard");
    await expect(installButton(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Account menu" })).toBeInViewport({ ratio: 1 });
    await expectNoSidewaysScroll(page);
    await page.screenshot({ path: testInfo.outputPath("dashboard.png") });

    const visitor = await openAs();
    await visitor.goto("/");
    await expect(installButton(visitor)).toBeVisible();
    await expectNoSidewaysScroll(visitor);
    await visitor.screenshot({ path: testInfo.outputPath("home.png") });
  });
});
