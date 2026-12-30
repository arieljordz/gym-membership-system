import { expect, test } from "../helpers.mjs";

test("visitors see the plans and can start joining with one", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Monthly Pass" })).toBeVisible();
  await page.getByRole("link", { name: "Choose Monthly Pass" }).click();
  await expect(page).toHaveURL(/\/register\?plan=/);
  await expect(page.getByText("Create your account first, then pay for your plan.")).toBeVisible();
});

test("an unknown address shows the not found page", async ({ page }) => {
  await page.goto("/no-such-page");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});
