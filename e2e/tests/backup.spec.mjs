// Runs after all other tests (see playwright.config.mjs): a restore signs
// everyone out and replaces the data that the other tests use.
import { ACCOUNTS, expect, signIn, signedInAs, test, uniqueName } from "../helpers.mjs";

const { password } = ACCOUNTS.admin;

test.use({ storageState: signedInAs("admin") });

test("an admin downloads a backup, changes data and restores it", async ({ page, openAs }, testInfo) => {
  test.setTimeout(120_000);
  const member = await openAs("member");
  await member.goto("/dashboard");
  await expect(member.getByRole("heading", { level: 1 })).toBeVisible();

  await page.goto("/admin/backup");
  await expect(page.getByText("A backup holds private data")).toBeVisible();
  await page.getByRole("button", { name: "Download a backup" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Your password", { exact: true }).fill("wrong");
  await dialog.getByRole("button", { name: "Download", exact: true }).click();
  await expect(dialog.getByText("The password is incorrect")).toBeVisible();
  await dialog.getByLabel("Your password", { exact: true }).fill(password);
  const downloading = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download", exact: true }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^gym-membership-system-\d{4}-\d\d-\d\d-\d{4}\.jsonl\.gz$/);
  const file = testInfo.outputPath("backup.jsonl.gz");
  await download.saveAs(file);
  await expect(dialog).toHaveCount(0);

  // A plan that isn't in the backup.
  const name = uniqueName("After backup");
  await page.goto("/admin/plans");
  await page.getByRole("button", { name: "Add plan" }).click();
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Price").fill("1");
  await dialog.getByRole("button", { name: "Add plan" }).click();
  await expect(page.getByRole("row").filter({ hasText: name })).toBeVisible();

  await page.goto("/admin/backup");
  await page.getByRole("button", { name: "Restore a backup" }).click();
  const choose = dialog.getByLabel("Backup file");
  await choose.setInputFiles({ name: "x.gz", mimeType: "application/gzip", buffer: Buffer.from("no backup") });
  await dialog.getByRole("button", { name: "Check the file" }).click();
  await expect(dialog.getByText("This is not a backup file of this app.")).toBeVisible();
  await choose.setInputFiles(file);
  await dialog.getByRole("button", { name: "Check the file" }).click();

  const plans = dialog.getByRole("row").filter({ hasText: "Plans" }).getByRole("cell");
  const [now, backup] = await plans.allTextContents();
  expect(Number(now)).toBe(Number(backup) + 1);
  await dialog.getByRole("button", { name: "Continue" }).click();

  // No way on without a backup of how things are now.
  await expect(dialog.getByRole("button", { name: "Continue" })).toHaveCount(0);
  await dialog.getByLabel("Your password", { exact: true }).fill(password);
  const safety = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download a backup of now" }).click();
  await safety;
  await dialog.getByRole("button", { name: "Continue" }).click();

  const restore = dialog.getByRole("button", { name: "Restore", exact: true });
  await dialog.getByLabel("Your password", { exact: true }).fill(password);
  await dialog.getByLabel("Type RESTORE to confirm").fill("restore");
  await expect(restore).toBeDisabled();
  await dialog.getByLabel("Type RESTORE to confirm").fill("RESTORE");
  await restore.click();

  // It can't be closed while it runs.
  await expect(dialog.getByRole("heading", { name: "Restoring the backup" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();

  await expect(dialog.getByRole("heading", { name: "Backup restored" })).toBeVisible({ timeout: 90_000 });
  await dialog.getByRole("button", { name: "Reload the app" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Backup" })).toBeVisible(); // still signed in
  await page.goto("/admin/plans");
  await expect(page.getByRole("row").filter({ hasText: "Monthly Pass" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(0);

  // The member is signed out, and can sign in again.
  await member.goto("/dashboard");
  await expect(member).toHaveURL(/\/login/);
  await signIn(member, ACCOUNTS.member);
  await expect(member).toHaveURL("/dashboard");
});
