import { ACCOUNTS, expect, newPerson, signIn, signedInAs, submitSignIn, test } from "../helpers.mjs";

const register = async (page, person, confirmPassword = person.password) => {
  await page.goto("/register");
  await page.getByLabel("First name").fill(person.firstName);
  await page.getByLabel("Last name").fill(person.lastName);
  await page.getByLabel("Email", { exact: true }).fill(person.email);
  await page.getByLabel("Password", { exact: true }).fill(person.password);
  await page.getByLabel("Confirm password", { exact: true }).fill(confirmPassword);
  await page.getByRole("button", { name: "Create account" }).click();
};

test("a wrong password is refused", async ({ page }) => {
  await signIn(page, { ...ACCOUNTS.member, password: "Wrong@12345" });
  await expect(page.getByText("Invalid email or password")).toBeVisible();
  await expect(page).toHaveURL("/login");
});

test("a new member registers, and is locked out after logging out", async ({ page }) => {
  const person = newPerson();
  await register(page, person);
  await expect(page).toHaveURL("/dashboard");
  await expect(page.getByText("No active membership")).toBeVisible();

  await page.getByRole("button", { name: "Account menu" }).click();
  await expect(page.getByText(person.email)).toBeVisible();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");

  await page.goto("/dashboard");
  await expect(page).toHaveURL("/login");
});

test("registering needs matching passwords", async ({ page }) => {
  await register(page, newPerson(), "Different123");
  await expect(page.getByText("The passwords don't match.")).toBeVisible();
  await expect(page).toHaveURL("/register");
});

test("registering with a used email is refused", async ({ page }) => {
  await register(page, { ...newPerson(), email: ACCOUNTS.member.email });
  await expect(page.getByText("Email is already registered")).toBeVisible();
});

test("signing in returns to the page that was asked for", async ({ page }) => {
  await page.goto("/payments");
  await expect(page).toHaveURL("/login");
  await submitSignIn(page, ACCOUNTS.member);
  await expect(page).toHaveURL("/payments");
});

const OFF_LIMITS = {
  member: ["/admin", "/admin/payments", "/scanner", "/front-desk"],
  staff: ["/admin", "/admin/members"],
};
for (const [role, paths] of Object.entries(OFF_LIMITS)) {
  test.describe(`as ${role}`, () => {
    test.use({ storageState: signedInAs(role) });

    for (const path of paths) {
      test(`${path} is off limits`, async ({ page }) => {
        await page.goto(path);
        await expect(page).toHaveURL("/dashboard");
      });
    }
  });
}
