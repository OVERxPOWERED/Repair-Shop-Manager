import { test, expect } from "@playwright/test";
import {
  guardLocalApiRequests,
  onboardShop,
  resetTestUser,
  signInWithTestPhone,
} from "./helpers";

test.describe("Parts, Stock In & Suppliers Flow", () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test.beforeEach(() => {
    resetTestUser();
  });

  test("add part with opening stock 5 -> stock in 10 from new supplier paying half -> item shows 15 -> supplier shows balance", async ({
    page,
  }) => {
    const { localApiHits } = guardLocalApiRequests(page);

    await signInWithTestPhone(page, "Suresh Patel");
    await onboardShop(page, {
      name: "Patel Mobile Care",
      shopTypeButtonName: /mobile & smartphone/i,
    });

    expect(localApiHits()).toBeGreaterThan(0);

    // 1. Navigate via More -> Parts & stock
    await page.locator("nav").getByRole("link", { name: /more/i }).dispatchEvent("click");
    await expect(page).toHaveURL(/\/more\/?/);

    await page.getByRole("button", { name: /parts & stock/i }).click();
    await expect(page).toHaveURL(/\/inventory\/?/);

    // 2. Add a part with opening stock 5
    await page.getByRole("button", { name: /add your first part/i }).click();

    await page.locator("#item-name").fill("iPhone 13 Battery");
    await page.locator("#item-brand").fill("Original");
    await page.locator("#item-price").fill("800");
    await page.locator("#item-cost").fill("350");
    await page.locator("#item-opening-stock").fill("5");

    await page.getByRole("button", { name: /^save$/i }).click();

    // Verify part appears in list showing 5 pcs
    await expect(page.getByText("iPhone 13 Battery").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("5 pcs").first()).toBeVisible();

    // 3. Go to Stock in -> add new supplier -> add 10 @ ₹350 (total ₹3,500), pay half ₹1,750
    await page.getByRole("link", { name: /stock in/i }).click();
    await expect(page).toHaveURL(/\/inventory\/stock-in\/?/);

    // Create new supplier inline
    await page.getByRole("button", { name: /new supplier/i }).click();
    await page.locator("#supplier-name").fill("Surat Wholesale Hub");
    await page.locator("#supplier-phone").fill("9876501234");
    await page.getByRole("button", { name: /^save$/i }).click();

    // Verify supplier is selected
    await expect(page.locator("#stockin-supplier")).toContainText("Surat Wholesale Hub");

    // Search and add part
    await page.locator("#stockin-item-search").fill("iPhone 13");
    await page.getByRole("button", { name: /iphone 13 battery/i }).click();

    // Set qty = 10, unit cost = 350 -> total ₹3,500.00
    await page.locator("#line-qty-0").fill("10");
    await page.locator("#line-cost-0").fill("350");
    await expect(page.getByText("₹3,500.00").first()).toBeVisible();

    // Entering an overpaid amount (₹4,000 > ₹3,500) blocks saving with error
    await page.locator("#stockin-paid").fill("4000");
    await expect(page.getByText(/paid amount cannot exceed the purchase total/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /save stock in/i })).toBeDisabled();

    // Pay half: ₹1,750
    await page.locator("#stockin-paid").fill("1750");
    await expect(page.getByRole("button", { name: /save stock in/i })).toBeEnabled();

    await page.getByRole("button", { name: /save stock in/i }).click();

    // 4. Back on inventory -> item now shows 15 pcs
    await expect(page).toHaveURL(/\/inventory\/?$/, { timeout: 10000 });
    await expect(page.getByText("15 pcs").first()).toBeVisible({ timeout: 10000 });

    // 5. Open Suppliers -> Surat Wholesale Hub shows ₹1,750.00 balance owed
    await page.getByRole("link", { name: /suppliers/i }).click();
    await expect(page).toHaveURL(/\/inventory\/suppliers\/?/);
    await expect(page.getByText("Surat Wholesale Hub").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("₹1,750.00").first()).toBeVisible();

    // Open supplier detail and verify balance + purchase tab
    await page.getByText("Surat Wholesale Hub").first().click();
    await expect(page).toHaveURL(/\/inventory\/suppliers\/detail\/\?id=/);
    await expect(page.getByText("₹1,750.00").first()).toBeVisible({ timeout: 10000 });
  });
});
