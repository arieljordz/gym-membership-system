import { expect, signedInAs, test } from "../helpers.mjs";

test.use({ storageState: signedInAs("member") });

test("a member opens the QR pass from the bottom tabs", async ({ page }) => {
  await page.goto("/dashboard");
  const tabs = page.locator(".tabbar");
  await expect(tabs).toBeVisible();
  await expect(page.locator(".sidebar")).toBeHidden();
  await tabs.getByRole("link", { name: "QR Pass" }).click();
  await expect(page).toHaveURL("/membership");
  await expect(page.getByRole("region", { name: "Membership pass" })).toContainText("John Doe");
});
