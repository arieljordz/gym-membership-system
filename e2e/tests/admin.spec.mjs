import { expect, signedInAs, test, uniqueName } from "../helpers.mjs";

test.use({ storageState: signedInAs("admin") });

test("every page in the admin menu opens without errors", async ({ page }) => {
  const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("response", (r) => {
    if (r.url().includes("/api/") && r.status() >= 400) problems.push(`${r.status()} ${r.url()}`);
  });

  await page.goto("/admin");
  const links = page.locator(".sidebar nav").getByRole("link");
  await expect(links).toHaveCount(11);
  for (const link of await links.all()) {
    await link.click();
    await expect(page).toHaveURL(await link.getAttribute("href"));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
  }
  expect(problems).toEqual([]);
});

test("an admin adds, edits, switches off and deletes a plan", async ({ page, openAs }) => {
  const name = uniqueName("Test plan");
  const row = page.getByRole("row").filter({ hasText: name });
  const visitor = await openAs();
  const offered = visitor.getByRole("heading", { name });

  await page.goto("/admin/plans");
  await page.getByRole("button", { name: "Add plan" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Type").selectOption("weekly");
  await expect(form.getByLabel("Days")).toHaveValue("7");
  await form.getByLabel("Price").fill("650");
  await form.getByRole("button", { name: "Add plan" }).click();
  await expect(row).toContainText("650");
  await visitor.goto("/");
  await expect(offered).toBeVisible();

  await page.getByRole("button", { name: `Edit ${name}` }).click();
  await form.getByLabel("Price").fill("700");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(row).toContainText("700");

  const offer = page.getByRole("switch", { name: `Offer ${name}` });
  await offer.click();
  await expect(offer).not.toBeChecked();
  await visitor.reload();
  await expect(visitor.getByRole("heading", { name: "Monthly Pass" })).toBeVisible();
  await expect(offered).toHaveCount(0);

  await page.getByRole("button", { name: `Delete ${name}` }).click();
  await form.getByRole("button", { name: "Delete plan" }).click();
  await expect(page.getByText("Plan deleted")).toBeVisible();
  await expect(row).toHaveCount(0);
});
