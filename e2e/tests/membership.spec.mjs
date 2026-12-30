import { expect, newPerson, readQr, signIn, test } from "../helpers.mjs";

// Signs a new member in on `page` and sends a payment that waits for review.
const payAsNewMember = async (page, sendProof) => {
  const person = newPerson();
  const registered = await page.request.post("/api/auth/register", { data: person });
  expect(registered.ok()).toBe(true);
  await signIn(page, person);
  await expect(page).toHaveURL("/dashboard");

  await page.goto("/plans");
  await page.getByRole("button", { name: "Choose Monthly Pass" }).click();
  const dialog = page.getByRole("dialog");
  // Read the price instead of expecting one: the seeded promos end with the year.
  const price = await dialog.locator(".summary-total dd").innerText();
  await dialog.getByRole("button", { name: "Continue to payment" }).click();
  await expect(dialog.locator(".pay-amount")).toHaveText(price);
  await dialog.getByRole("button", { name: "I've sent the payment" }).click();
  await sendProof(page);
  await expect(page.getByRole("dialog", { name: "Waiting for approval" })).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("is waiting for the gym's approval")).toBeVisible();
  return { fullName: `${person.firstName} ${person.lastName}`, price };
};

const openReview = async (admin, { fullName, price }) => {
  await admin.goto("/admin/payments");
  await admin.getByRole("button", { name: `Review payment from ${fullName}` }).click();
  const review = admin.getByRole("dialog", { name: "Review payment" });
  await expect(review.getByAltText(`Proof of payment from ${fullName}`)).toBeVisible();
  await expect(review.locator(".pay-amount")).toHaveText(price);
  return review;
};

test("a member pays, is approved, and gets in with the QR pass", async ({ page, openAs, sendProof }) => {
  const member = await payAsNewMember(page, sendProof);

  const admin = await openAs("admin");
  const review = await openReview(admin, member);
  await review.getByRole("button", { name: "Approve" }).click();
  await expect(admin.getByText(`Approved. ${member.fullName}'s membership is active.`)).toBeVisible();

  await page.goto("/membership");
  const pass = page.getByRole("region", { name: "Membership pass" });
  await expect(pass.getByText("Active", { exact: true })).toBeVisible();
  await expect(pass.getByText(/New code in \d+s/)).toBeVisible();
  const code = await readQr(pass.locator(".pass-code svg"));
  expect(code).toMatch(/^G2:/);

  const staff = await openAs("staff");
  await staff.goto("/scanner");
  await staff.getByText("Use a handheld scanner").click();
  await staff.getByLabel("Click here, then scan the member's code").fill(code);
  await staff.getByRole("button", { name: "Check", exact: true }).click();
  await expect(staff.getByRole("alert").filter({ hasText: member.fullName })).toContainText("Checked in");
});

test("a rejected member sees why and can send a new proof", async ({ page, openAs, sendProof }) => {
  const member = await payAsNewMember(page, sendProof);

  const admin = await openAs("admin");
  const review = await openReview(admin, member);
  await review.getByRole("button", { name: "Reject" }).click();
  const confirm = admin.getByRole("dialog", { name: "Reject this payment?" });
  await confirm.getByLabel("Reason").fill("The photo is blurry");
  await confirm.getByRole("button", { name: "Reject payment" }).click();
  await expect(admin.getByText("Payment rejected.")).toBeVisible();

  await page.goto("/plans");
  await expect(page.getByText(/was rejected: The photo is blurry/)).toBeVisible();
  await page.getByRole("button", { name: "Send proof" }).click();
  await page.getByRole("button", { name: "I've sent the payment" }).click();
  await sendProof(page);
  await expect(page.getByRole("dialog", { name: "Waiting for approval" })).toBeVisible();
});
