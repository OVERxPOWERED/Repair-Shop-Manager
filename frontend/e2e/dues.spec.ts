import { test, expect } from "@playwright/test";
import {
  guardLocalApiRequests,
  onboardShop,
  resetTestUser,
  signInWithTestPhone,
} from "./helpers";

test.describe("Udhaar / Customer Dues Flow", () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test.beforeEach(() => {
    resetTestUser();
  });

  test("deliver job with balance -> Dues shows customer -> Collect -> Dues empty", async ({
    page,
  }) => {
    const { localApiHits } = guardLocalApiRequests(page);

    await signInWithTestPhone(page, "Amit Verma");
    await onboardShop(page, {
      name: "Metro Mobile Fix",
      shopTypeButtonName: /mobile & smartphone/i,
    });

    expect(localApiHits()).toBeGreaterThan(0);

    // 1. Create a job with ₹1,500 estimate and no advance
    await page.getByRole("link", { name: /add job sheet/i }).first().click();
    await expect(page).toHaveURL(/\/jobs\/new\/?/);

    await page.getByRole("button", { name: /new customer/i }).click();
    await page.getByLabel(/customer name/i).fill("Vikram Mehta");
    await page.getByLabel(/mobile number/i).fill("7777012345");

    await page.getByRole("button", { name: /^mobile$/i }).click();
    await page.getByRole("button", { name: /\+ other brand/i }).click();
    await page.getByPlaceholder(/specify brand name/i).fill("Samsung");
    await page.locator("#intake-device-model").fill("Galaxy S23");

    await page.getByRole("button", { name: /^next$/i }).click();

    // Step 2: Problem
    await page.getByLabel(/fault description/i).fill("Screen cracked");
    await page.getByRole("button", { name: /^next$/i }).click();

    // Step 3: Estimate ₹1,500
    const estimateInput = page.locator("#intake-estimate-cost");
    await expect(estimateInput).toBeVisible();
    await estimateInput.fill("1500");
    await page.getByRole("button", { name: /^review$/i }).click();

    // Step 4: Review -> Create
    await page.getByRole("button", { name: /create job sheet/i }).click();
    await expect(page).toHaveURL(/\/jobs\/detail\/\?id=/, { timeout: 15000 });

    // 2. Progress job: received -> in_repair -> repaired -> ready_for_pickup -> delivered
    const advanceStatus = async (targetPattern: RegExp, confirmPattern: RegExp) => {
      // Use dispatchEvent so a visible bottom-right toast does not intercept the tap at 360px.
      await page.getByRole("button", { name: /update status/i }).dispatchEvent("click");
      await page.getByRole("button", { name: targetPattern }).click();
      await page.getByRole("button", { name: confirmPattern }).click();
      await expect(page.getByRole("button", { name: confirmPattern })).toHaveCount(0, {
        timeout: 10000,
      });
    };

    await advanceStatus(/in repair/i, /confirm status change/i);
    await advanceStatus(/^repaired$/i, /confirm status change/i);
    await advanceStatus(/ready for pickup/i, /confirm status change/i);
    await advanceStatus(/^delivered$/i, /deliver anyway \(udhaar/i);

    // 3. Home -> To collect tile links to Dues
    await page.locator("nav").getByRole("link", { name: /home/i }).dispatchEvent("click");
    await expect(page).toHaveURL(/\/home\/?/);
    const toCollectTile = page.getByRole("link", { name: /to collect/i });
    await expect(toCollectTile).toBeVisible({ timeout: 10000 });
    await expect(toCollectTile).toContainText("₹1,500.00");
    await toCollectTile.click();

    // 4. Dues screen shows Vikram Mehta with ₹1,500.00
    await expect(page).toHaveURL(/\/more\/dues\/?/);
    await expect(page.getByText("Vikram Mehta").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("₹1,500.00").first()).toBeVisible();

    // 5. Collect ₹1,500 cash
    await page.getByRole("button", { name: /^collect$/i }).click();
    const collectInput = page.locator("#collect-amount-input");
    await expect(collectInput).toBeVisible();
    await expect(collectInput).toHaveValue("1500.00");
    await page.getByRole("button", { name: /collect payment/i }).click();

    // Confirmation shows New balance ₹0.00
    await expect(page.getByText("Collected ₹1,500.00", { exact: true })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("₹0.00").first()).toBeVisible();
    await page.getByRole("button", { name: /^done$/i }).click();

    // 6. Dues list is now empty
    await expect(page.getByText(/no pending dues/i)).toBeVisible({ timeout: 10000 });
  });
});
