import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test as base, expect } from "@playwright/test";
import jsQR from "jsqr";

export { expect };

// Accounts created by server/src/seed/seed.js.
export const ACCOUNTS = {
  admin: { email: "admin@demo.test", password: "Admin@12345", home: "/admin" },
  staff: { email: "staff@demo.test", password: "Staff@12345", home: "/scanner" },
  member: { email: "member@demo.test", password: "Member@12345", home: "/dashboard" },
};

// Saved sign-ins, made by auth.setup.mjs. Don't log out with these: it ends
// the session for the other tests too.
export const signedInAs = (role) => path.join(import.meta.dirname, `.output/auth/${role}.json`);

export const uniqueName = (prefix) => `${prefix} ${randomUUID().slice(0, 8)}`;

/** Someone who isn't in the database yet. */
export const newPerson = () => {
  const id = randomUUID().slice(0, 8);
  return { firstName: "Test", lastName: `Member-${id}`, email: `member-${id}@example.com`, password: "Passw0rd123" };
};

/** Fills in the sign-in form on the current page. */
export const submitSignIn = async (page, { email, password }) => {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
};

export const signIn = async (page, account) => {
  await page.goto("/login");
  await submitSignIn(page, account);
};

/** Reads the QR code on screen, like a camera would. */
export const readQr = async (svg) => {
  const { pixels, size } = await svg.evaluate(async (el) => {
    const size = 400;
    const copy = el.cloneNode(true);
    copy.setAttribute("width", size);
    copy.setAttribute("height", size);
    const img = new Image();
    img.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
    await img.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size });
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, size, size);
    return { pixels: [...ctx.getImageData(0, 0, size, size).data], size };
  });
  const code = jsQR(Uint8ClampedArray.from(pixels), size, size);
  if (!code) throw new Error("No readable QR code on the page");
  return code.data;
};

const PROOF_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

export const test = base.extend({
  /** Opens a separate browser session: `await openAs("admin")`, or `openAs()` signed out. */
  openAs: async ({ browser, contextOptions }, use) => {
    const contexts = [];
    await use(async (role) => {
      const context = await browser.newContext({
        ...contextOptions,
        storageState: role ? signedInAs(role) : { cookies: [], origins: [] },
      });
      contexts.push(context);
      return context.newPage();
    });
    await Promise.all(contexts.map((c) => c.close()));
  },

  /** `await sendProof(page)` completes the open proof step. The uploaded file is removed after the test. */
  sendProof: async ({}, use) => {
    const uploaded = [];
    await use(async (page) => {
      await page.locator("#pay-proof").setInputFiles({ name: "proof.png", mimeType: "image/png", buffer: PROOF_PNG });
      const answer = page.waitForResponse((r) => r.url().endsWith("/api/payments") && r.request().method() === "POST");
      await page.getByRole("button", { name: "Submit for approval" }).click();
      const { data } = await (await answer).json();
      if (data?.proofImage) uploaded.push(path.basename(data.proofImage));
    });
    for (const name of uploaded) {
      fs.rmSync(path.join(import.meta.dirname, "../server/uploads", name), { force: true });
    }
  },
});
