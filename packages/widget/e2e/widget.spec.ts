import { expect, test } from "@playwright/test";

const LOOT = "http://127.0.0.1:47174";
const page_url = `/?origin=${encodeURIComponent(LOOT)}&chest=6&network=testnet`;

test("card renders", async ({ page }) => {
  await page.goto(page_url);
  const card = page.locator("#slot div").first();
  await expect(card.getByText("What has keys but opens no locks?")).toBeVisible();
  await expect(card.getByText("10 XLM")).toBeVisible();
  await expect(card.getByRole("button", { name: "Claim" })).toBeEnabled();
});

test("popup opens on Claim", async ({ page }) => {
  await page.goto(page_url);
  const claim = page.locator("#slot div").first().getByRole("button", { name: "Claim" });
  const [popup] = await Promise.all([page.waitForEvent("popup"), claim.click()]);
  await popup.waitForLoadState();
  expect(popup.url()).toContain("/widget/claim/6");
  expect(popup.url()).toContain("network=testnet");
  await popup.close();
});

test("cancelled is reported when the popup is closed", async ({ page }) => {
  await page.goto(page_url);
  const claim = page.locator("#slot div").first().getByRole("button", { name: "Claim" });
  const [popup] = await Promise.all([page.waitForEvent("popup"), claim.click()]);
  await popup.waitForLoadState();
  await popup.close();
  await expect(page.locator("#log")).toContainText('"status": "cancelled"', { timeout: 5000 });
});
