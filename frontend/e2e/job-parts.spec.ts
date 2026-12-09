import { test, expect } from "@playwright/test";
import {
  guardLocalApiRequests,
  onboardShop,
  resetTestUser,
  signInWithTestPhone,
} from "./helpers";

test.describe("Parts on Jobs & Low Stock Flow", () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test.beforeEach(() => {
    resetTestUser();
  });

  test("add part with stock 5 -> add 2 to job from stock -> deliver job -> item shows 3", async ({
    page,
  }) => {
    const { localApiHits } = guardLocalApiRequests(page);

    await signInWithTestPhone(page, "Rajesh Sharma");
    await onboardShop(page, {
      name: "Sharma Mobile Care",
      shopTypeButtonName: /mobile & smartphone/i,
    });

    expect(localApiHits()).toBeGreaterThan(0);

    // 1. Add a part with opening stock 5 and reorder level 3
    await page.locator("nav").getByRole("link", { name: /more/i }).dispatchEvent("click");
    await expect(page).toHaveURL(/\/more\/?/);

    await page.getByRole("button", { name: /parts & stock/i }).click();
    await expect(page).toHaveURL(/\/inventory\/?/);

    await page.getByRole("button", { name: /add your first part/i }).click();
    await page.locator("#item-name").fill("iPhone 13 Battery");
    await page.locator("#item-brand").fill("Original");
    await page.locator("#item-price").fill("800");
    await page.locator("#item-cost").fill("350");
    await page.locator("#item-reorder").fill("3");
    await page.locator("#item-opening-stock").fill("5");
    await page.getByRole("button", { name: /^save$/i }).click();

    await expect(page.getByText("iPhone 13 Battery").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("5 pcs").first()).toBeVisible();

    // 2. Create a job
    await page.locator("nav").getByRole("link", { name: /home/i }).dispatchEvent("click");
    await expect(page).toHaveURL(/\/home\/?/);

    await page.getByRole("link", { name: /add job sheet/i }).first().click();
    await expect(page).toHaveURL(/\/jobs\/new\/?/);

    await page.getByRole("button", { name: /new customer/i }).click();
    await page.getByLabel(/customer name/i).fill("Karan Gupta");
    await page.getByLabel(/mobile number/i).fill("7777022334");

    await page.getByRole("button", { name: /^mobile$/i }).click();
    await page.getByRole("button", { name: /\+ other brand/i }).click();
    await page.getByPlaceholder(/specify brand name/i).fill("Apple");
    await page.locator("#intake-device-model").fill("iPhone 13");
    await page.getByRole("button", { name: /^next$/i }).click();

    await page.getByLabel(/fault description/i).fill("Battery swollen");
    await page.getByRole("button", { name: /^next$/i }).click();

    await page.getByRole("button", { name: /^review$/i }).click();
    await page.getByRole("button", { name: /create job sheet/i }).click();
    await expect(page).toHaveURL(/\/jobs\/detail\/\?id=/, { timeout: 15000 });

    // 3. Add 2 x iPhone 13 Battery to the job from stock
    await page.getByRole("button", { name: /add part from stock/i }).click();
    await expect(page.getByText("iPhone 13 Battery").first()).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: /iphone 13 battery/i }).click();

    await page.locator("#stock-part-qty").fill("2");
    await page.getByRole("button", { name: /^add part$/i }).click();

    // Line shows Reserved badge and cost/margin visible for Owner
    await expect(page.getByText("iPhone 13 Battery").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/^reserved$/i).first()).toBeVisible();
    await expect(page.getByText("₹1,600.00").first()).toBeVisible();

    // 4. Deliver the job
    const advanceStatus = async (targetPattern: RegExp, confirmPattern: RegExp) => {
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

    await expect(page.getByText(/^used$/i).first()).toBeVisible({ timeout: 10000 });

    // 5. Check Inventory -> item now shows 3 pcs
    await page.locator("nav").getByRole("link", { name: /more/i }).dispatchEvent("click");
    await expect(page).toHaveURL(/\/more\/?/);
    await page.getByRole("button", { name: /parts & stock/i }).click();
    await expect(page).toHaveURL(/\/inventory\/?/);
    await expect(page.getByText("iPhone 13 Battery").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("3 pcs").first()).toBeVisible({ timeout: 10000 });

    // 6. Home shows Low stock (1) and opens the low-stock reorder list
    await page.locator("nav").getByRole("link", { name: /home/i }).dispatchEvent("click");
    await expect(page).toHaveURL(/\/home\/?/);
    const lowStockCard = page.getByRole("link", { name: /low stock \(1\)/i });
    await expect(lowStockCard).toBeVisible({ timeout: 10000 });
    await lowStockCard.click();
    await expect(page).toHaveURL(/\/inventory\/low-stock\/?/);
    await expect(page.getByText("iPhone 13 Battery").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("+3 pcs").first()).toBeVisible();
  });
});
