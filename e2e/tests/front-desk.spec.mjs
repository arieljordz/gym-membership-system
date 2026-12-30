import { expect, newPerson, signedInAs, test } from "../helpers.mjs";

test.use({ storageState: signedInAs("staff") });

test("staff register a member, sell a plan, and check them in by name", async ({ page }) => {
  const { firstName, lastName, email } = newPerson();
  const fullName = `${firstName} ${lastName}`;

  await page.goto("/front-desk");
  await page.getByRole("button", { name: "New member" }).click();
  await page.getByLabel("First name").fill(firstName);
  await page.getByLabel("Last name").fill(lastName);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Register member" }).click();
  await expect(page.getByText("No membership", { exact: true })).toBeVisible();

  await page.getByRole("radio", { name: /Weekly Pass/ }).check();
  const price = await page.locator(".pay-amount").innerText();
  await page.getByRole("button", { name: "Record payment and activate" }).click();
  await expect(page.getByRole("heading", { name: "Payment recorded" })).toBeVisible();
  await expect(page.getByText(`${price}, Cash`)).toBeVisible();
  await expect(page.getByText(/^OR-\d{4}-\d{6}$/)).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Receipt (PDF)" }).click();
  const receipt = await download;
  expect(receipt.suggestedFilename()).toMatch(/^receipt-OR-.*\.pdf$/);
  expect(await receipt.failure()).toBeNull(); // waits until it's complete

  await page.goto("/scanner");
  // A second scan within a minute is ignored, so nobody is checked straight back out.
  for (const outcome of ["Checked in", "Already scanned"]) {
    await page.getByLabel("Name, email or phone").fill(email);
    await page.getByRole("button", { name: `Check in or out ${fullName}` }).click();
    const result = page.getByRole("alert").getByRole("button", { name: fullName });
    await expect(result).toContainText(outcome);
    await result.click(); // closes it
  }
});

test("the scanner refuses an unknown code", async ({ page }) => {
  await page.goto("/scanner");
  await page.getByText("Use a handheld scanner").click();
  await page.getByLabel("Click here, then scan the member's code").fill("not-a-gym-code");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.getByRole("alert").getByRole("button", { name: "Code not accepted" })).toBeVisible();
});
