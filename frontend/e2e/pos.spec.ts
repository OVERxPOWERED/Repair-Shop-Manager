import { test, expect } from "@playwright/test";
import {
  guardLocalApiRequests,
  onboardShop,
  resetTestUser,
  signInWithTestPhone,
} from "./helpers";

test.describe("POS Counter Sale, Quick Bill & Sale Return Flow", () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test.beforeEach(() => {
    resetTestUser();
  });

  test("add item stock 5 -> counter sell 2 cash (stock 3) -> Quick Bill ₹100 UPI -> Sales history -> return 1 item (stock 4)", async ({
    page,
  }) => {
    const { localApiHits } = guardLocalApiRequests(page);

    await signInWithTestPhone(page, "Suresh Patel");
    await onboardShop(page, {
      name: "Patel Mobile Care",
      shopTypeButtonName: /mobile & smartphone/i,
    });

    expect(localApiHits()).toBeGreaterThan(0);

    // 1. Add an inventory item with opening stock 5
    await page.locator("nav").getByRole("link", { name: /more/i }).dispatchEvent("click");
    await expect(page).toHaveURL(/\/more\/?/);

    await page.getByRole("button", { name: /parts & stock/i }).click();
    await expect(page).toHaveURL(/\/inventory\/?/);

    await page.getByRole("button", { name: /add your first part/i }).click();
    await page.locator("#item-name").fill("Tempered Glass Pro");
    await page.locator("#item-price").fill("150");
    await page.locator("#item-cost").fill("40");
    await page.locator("#item-opening-stock").fill("5");
    await page.getByRole("button", { name: /^save$/i }).click();

    await expect(page.getByText("Tempered Glass Pro").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("5 pcs").first()).toBeVisible();

    // 2. Navigate via More -> Counter sale
    await page.locator("nav").getByRole("link", { name: /more/i }).dispatchEvent("click");
    await expect(page).toHaveURL(/\/more\/?/);

    await page.getByRole("button", { name: /counter sale/i }).click();
    await expect(page).toHaveURL(/\/pos\/?/);

    // Search and add item twice (qty 2)
    await page.locator("#pos-item-search").fill("Tempered Glass");
    await page.getByRole("button", { name: /tempered glass pro/i }).click();
    await expect(page.getByText("₹150.00").first()).toBeVisible();

    await page.getByRole("button", { name: /increase quantity/i }).click();
    await expect(page.getByText("₹300.00").first()).toBeVisible();

    // Charge paying ₹300 cash
    await page.locator("#pos-charge-btn").click();
    await expect(page.getByRole("button", { name: /complete sale/i })).toBeEnabled();
    await page.getByRole("button", { name: /complete sale/i }).click();

    await expect(page.getByRole("heading", { name: /sale #1 complete/i })).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: /new sale/i }).click();

    // Verify item stock is now 3 pcs
    await page.locator("nav").getByRole("link", { name: /more/i }).dispatchEvent("click");
    await page.getByRole("button", { name: /parts & stock/i }).click();
    await expect(page.getByText("3 pcs").first()).toBeVisible({ timeout: 10000 });

    // 3. Home -> Quick Bill ₹100 UPI
    await page.locator("nav").getByRole("link", { name: /home/i }).dispatchEvent("click");
    await expect(page).toHaveURL(/\/home\/?/);

    await page.getByRole("link", { name: /quick bill/i }).click();
    await expect(page).toHaveURL(/\/pos\/\?mode=quick/);

    await page.locator("#quick-desc").fill("Speaker cleaning");
    await page.locator("#quick-amount").fill("100");
    await page.locator("#quick-add-btn").click();

    await page.locator("#pos-charge-btn").click();
    await page.getByRole("button", { name: /^upi$/i }).click();
    await page.getByRole("button", { name: /complete sale/i }).click();

    await expect(page.getByRole("heading", { name: /sale #2 complete/i })).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: /new sale/i }).click();

    // 4. Open Sales history -> verify Quick Bill ₹100 appears, open Counter Sale #1 and return 1 item
    await page.getByRole("link", { name: /sales/i }).click();
    await expect(page).toHaveURL(/\/pos\/sales\/?/);

    await expect(page.getByText("#2").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("₹100.00").first()).toBeVisible();

    await page.getByRole("link", { name: /#1/i }).first().click();
    await expect(page).toHaveURL(/\/pos\/sales\/detail\/\?id=/);

    await page.getByRole("button", { name: /return items/i }).click();
    await page.getByRole("button", { name: /increase return quantity/i }).click();
    await page.locator("#pos-return-reason").fill("Wrong glass size");
    await page.getByRole("button", { name: /confirm return/i }).click();

    await expect(page.getByText(/returned 1/i).first()).toBeVisible({ timeout: 10000 });

    // 5. Verify inventory item now shows 4 pcs
    await page.locator("nav").getByRole("link", { name: /more/i }).dispatchEvent("click");
    await page.getByRole("button", { name: /parts & stock/i }).click();
    await expect(page.getByText("4 pcs").first()).toBeVisible({ timeout: 10000 });
  });

  test("toggling Track parts and stock off hides More inventory entries and POS item search", async ({
    page,
  }) => {
    guardLocalApiRequests(page);

    await signInWithTestPhone(page, "Suresh Patel");
    await onboardShop(page, {
      name: "Patel Service Center",
      shopTypeButtonName: /mobile & smartphone/i,
    });

    // Navigate to More -> Jobs & Workflow settings and turn off Track parts and stock
    await page.locator("nav").getByRole("link", { name: /more/i }).dispatchEvent("click");
    await expect(page).toHaveURL(/\/more\/?/);
    await expect(page.getByRole("button", { name: /^parts & stock/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /^stock in/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /^suppliers/i })).toBeVisible();

    await page.getByRole("button", { name: /jobs & workflow/i }).click();
    await expect(page).toHaveURL(/\/more\/settings\/jobs\/?/);

    const trackSwitch = page.locator("#track-inventory");
    await expect(trackSwitch).toBeVisible();
    await trackSwitch.click();
    await page.getByRole("button", { name: /save changes/i }).click();
    await expect(page.getByText(/job policies updated/i)).toBeVisible({ timeout: 10000 });

    // Back to More -> Parts & stock, Stock in, Suppliers are gone
    await page.locator("nav").getByRole("link", { name: /more/i }).dispatchEvent("click");
    await expect(page).toHaveURL(/\/more\/?/);
    await expect(page.getByRole("button", { name: /^parts & stock/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^stock in/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^suppliers/i })).toHaveCount(0);

    // Counter sale in POS works as Quick Bill only (no item search/scan)
    await page.getByRole("button", { name: /counter sale/i }).click();
    await expect(page).toHaveURL(/\/pos\/?/);
    await expect(page.locator("#pos-item-search")).toHaveCount(0);
    await expect(page.locator("#quick-desc")).toBeVisible();
  });
});
