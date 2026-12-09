import { test, expect } from "@playwright/test";
import {
  guardLocalApiRequests,
  onboardShop,
  resetTestUser,
  signInWithTestPhone,
} from "./helpers";

test.describe("Khata Expenses and Day Close Flow", () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test.beforeEach(() => {
    resetTestUser();
  });

  test("onboard -> open drawer ₹500 -> cash expense ₹50 -> close day ₹450 -> difference ₹0 -> history", async ({
    page,
  }) => {
    const { localApiHits } = guardLocalApiRequests(page);

    await signInWithTestPhone(page, "Vikram Shah");
    await onboardShop(page, {
      name: "Apex Mobile Care",
      shopTypeButtonName: /mobile & smartphone/i,
    });

    expect(localApiHits()).toBeGreaterThan(0);

    // 1. Home: Today's drawer -> Open drawer ₹500
    await expect(page.getByText(/today.?s drawer/i)).toBeVisible();
    await page.getByRole("button", { name: /open drawer/i }).click();

    const openingInput = page.locator("#opening-cash-input");
    await expect(openingInput).toBeVisible();
    await openingInput.fill("500");
    await page.getByRole("button", { name: /^open drawer$/i }).last().click();

    await expect(page.getByText(/cash ₹500\.00/i)).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole("link", { name: /close day/i })).toBeVisible();

    // 2. More -> Expenses -> Add cash expense ₹50 (Tea & Snacks)
    // Trigger click on the nav link directly so a visible bottom-right toast does not swallow the tap.
    await page.locator("nav").getByRole("link", { name: /more/i }).dispatchEvent("click");
    await expect(page).toHaveURL(/\/more\/?/);

    await page.getByRole("button", { name: /^expenses/i }).click();
    await expect(page).toHaveURL(/\/more\/expenses\/?/);

    await page.getByRole("button", { name: /^add$/i }).click();

    const expAmountInput = page.locator("#expense-amount-input");
    await expect(expAmountInput).toBeVisible();
    await expAmountInput.fill("50");
    await page.getByRole("button", { name: /tea & snacks/i }).click();
    await page.getByRole("button", { name: /^cash$/i }).click();
    await page.getByRole("button", { name: /save expense/i }).click();

    await expect(page.getByText("Tea & Snacks").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("₹50.00").first()).toBeVisible();

    // 3. Home -> Close day (or More -> Day Close & Register)
    await page.locator("nav").getByRole("link", { name: /home/i }).dispatchEvent("click");
    await expect(page).toHaveURL(/\/home\/?/);
    await expect(page.getByText(/cash ₹450\.00/i)).toBeVisible({ timeout: 10000 });

    await page.getByRole("link", { name: /close day/i }).click();
    await expect(page).toHaveURL(/\/more\/register\/?/);

    // Expected cash is ₹450.00
    await expect(page.getByText("₹450.00").first()).toBeVisible();

    // Count ₹450 via denominations: 2 x ₹200 + 1 x ₹50 = ₹450
    await page.getByRole("spinbutton", { name: "₹200 notes" }).fill("2");
    await page.getByRole("spinbutton", { name: "₹50 notes" }).fill("1");

    // Difference ₹0 (Exact match) in green
    await expect(page.getByText(/exact match/i)).toBeVisible();
    await expect(page.getByText("₹0.00").first()).toBeVisible();

    // Confirm close
    await page.getByRole("button", { name: /confirm & close day/i }).click();

    // Summary & History show ₹0.00 difference and ₹450.00 expected/counted
    await expect(page.getByText(/day close summary/i)).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole("button", { name: /^print$/i }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^share$/i }).first()).toBeVisible();

    await expect(page.getByText(/session history/i)).toBeVisible();
    await expect(page.getByText(/opened by vikram shah/i)).toBeVisible();
  });
});
