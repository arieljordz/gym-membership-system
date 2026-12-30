import { ACCOUNTS, expect, signIn, signedInAs, test as setup } from "../helpers.mjs";

// Signs in once per role and saves it, so tests can start signed in. It also
// keeps the suite under the server's limit of 50 sign-ins per 15 minutes.
for (const [role, account] of Object.entries(ACCOUNTS)) {
  setup(`${role} signs in and lands on ${account.home}`, async ({ page }) => {
    await signIn(page, account);
    await expect(page).toHaveURL(account.home);
    await page.context().storageState({ path: signedInAs(role) });
  });
}
