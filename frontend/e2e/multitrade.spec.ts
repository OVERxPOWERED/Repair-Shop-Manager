import { test, expect } from "@playwright/test";
import {
  guardLocalApiRequests,
  onboardShop,
  resetTestUser,
  signInWithTestPhone,
} from "./helpers";

test.describe("Multi-Trade Appliance Flow", () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test.beforeEach(() => {
    resetTestUser();
  });

  test("TV & Appliance onboarding -> on-site AC job -> visit views -> category settings -> Hindi intake", async ({
    page,
  }) => {
    const { localApiHits } = guardLocalApiRequests(page);

    // 1. Sign in -> profile setup -> onboard TV & Appliance shop
    await signInWithTestPhone(page, "Suresh Patel");
    await onboardShop(page, {
      name: "CoolCare Appliances",
      shopTypeButtonName: /tv & home appliance/i,
    });

    expect(localApiHits()).toBeGreaterThan(0);

    // Home shows appliance shop header label
    await expect(page.getByText("TV & Appliance Repair")).toBeVisible();

    // 2. Step 1 (Customer & Device): New Customer (with +91 5555... number and address)
    await page.getByRole("link", { name: /add job sheet/i }).first().click();
    await expect(page).toHaveURL(/\/jobs\/new\/?/);

    await page.getByRole("button", { name: /new customer/i }).click();
    await page.getByLabel(/customer name/i).fill("Asha Devi");
    await page.getByLabel(/mobile number/i).fill("5555012345");
    const customerAddress = "42 MG Road, Vijay Nagar, Indore";
    await page.getByLabel(/address/i).fill(customerAddress);

    // Service type (On-site visit) in the same Step 1
    await page.getByRole("button", { name: /on-site visit/i }).click();

    // Address prefilled from customer
    const visitAddressInput = page.locator("#visit-address");
    await expect(visitAddressInput).toHaveValue(customerAddress);

    // Date Today, Slot Morning, Visit fee 300
    await page.getByRole("button", { name: /^today$/i }).click();
    await page.getByRole("button", { name: /^morning$/i }).click();
    await page.getByLabel(/visit charge/i).fill("300");

    // Category AC must be present; Mobile must NOT be offered
    const acBtn = page.getByRole("button", { name: /^AC$/i });
    await expect(acBtn).toBeVisible();
    await expect(page.getByRole("button", { name: /^Mobile$/i })).toHaveCount(0);
    await acBtn.click();

    // Serial number field present, IMEI field absent
    const serialInput = page.getByLabel(/serial no\./i);
    await expect(serialInput).toBeVisible();
    await expect(page.getByLabel(/imei/i)).toHaveCount(0);

    // Fill brand, model, serial
    await page.getByRole("button", { name: /\+ other brand/i }).click();
    await page.getByPlaceholder(/specify brand name/i).fill("Voltas");
    await page.locator("#intake-device-model").fill("SAC-183V");
    await serialInput.fill("VOLTAS998877");

    await page.getByRole("button", { name: /^next$/i }).click();

    // Step 2: Problem & Condition
    // Fault chip "Not Cooling" appears and can be tapped
    const notCoolingChip = page.getByRole("button", { name: /not cooling/i });
    await expect(notCoolingChip).toBeVisible();
    await notCoolingChip.click();
    await expect(page.getByLabel(/fault description/i)).toHaveValue(/Not Cooling/i);

    // No PIN/pattern lock section for AC
    await expect(page.getByText(/device lock/i)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^pin$/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^pattern$/i })).toHaveCount(0);

    await page.getByRole("button", { name: /^next$/i }).click();

    // Step 3: Estimate & Assignment -> Skip to review
    await page.getByRole("button", { name: /skip to review/i }).click();

    // Step 4 (Review): Submit
    await page.getByRole("button", { name: /create job sheet/i }).click();
    await expect(page).toHaveURL(/\/jobs\/detail\/\?id=/, { timeout: 15000 });

    // 3. Job detail: Visit card + Open in Maps + Call customer + Visit fee line item / ₹300
    await expect(page.getByRole("heading", { name: /visit details/i })).toBeVisible();
    await expect(page.getByText(customerAddress)).toBeVisible();
    await expect(page.getByRole("button", { name: /open in maps/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /call customer/i }).filter({ hasText: /call customer/i })).toBeVisible();
    await expect(page.getByText("Visit charge")).toBeVisible();
    await expect(page.getByText("₹300.00").first()).toBeVisible();

    // 4. Jobs list: "Visits today" chip shows this job with On-site badge
    await page.getByRole("button", { name: /^jobs$/i }).click();
    await expect(page).toHaveURL(/\/jobs\/?/);
    await page.getByRole("button", { name: /visits today/i }).click();
    await expect(page).toHaveURL(/visits_today=true/);
    await expect(page.getByText("Asha Devi")).toBeVisible();
    await expect(page.getByText(/On-site/i)).toBeVisible();

    // 5. Home shows "Today's visits (1)"
    await page.locator("nav").getByRole("link", { name: /home/i }).click();
    await expect(page).toHaveURL(/\/home\/?/);
    await expect(page.getByText(/Today's visits \(1\)/i)).toBeVisible();

    // 6. Settings -> Device categories
    await page.locator("nav").getByRole("link", { name: /more/i }).click();
    await expect(page).toHaveURL(/\/more\/?/);
    await page.getByRole("button", { name: /device categories/i }).click();
    await expect(page).toHaveURL(/\/more\/settings\/categories\/?/);

    const acSwitch = page.getByRole("switch", { name: /toggle ac active/i });
    await expect(acSwitch).toBeVisible();
    await expect(acSwitch).toBeChecked();

    // Toggle Microwave off, reload, verify off; toggle on, reload, verify on
    const microwaveSwitch = page.getByRole("switch", { name: /toggle microwave active/i });
    await expect(microwaveSwitch).toBeChecked();

    const patchOff = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/device-categories/") &&
        res.request().method() === "PATCH" &&
        res.ok()
    );
    await microwaveSwitch.click();
    await patchOff;
    await expect(microwaveSwitch).not.toBeChecked();

    await page.reload();
    await expect(
      page.getByRole("switch", { name: /toggle microwave active/i })
    ).not.toBeChecked();

    const patchOn = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/device-categories/") &&
        res.request().method() === "PATCH" &&
        res.ok()
    );
    await page.getByRole("switch", { name: /toggle microwave active/i }).click();
    await patchOn;
    await expect(
      page.getByRole("switch", { name: /toggle microwave active/i })
    ).toBeChecked();

    await page.reload();
    await expect(
      page.getByRole("switch", { name: /toggle microwave active/i })
    ).toBeChecked();

    // Add custom category named "कूलर"
    await page.getByRole("button", { name: /add category/i }).click();
    await page.getByLabel(/category name/i).fill("कूलर");
    const createCatRes = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/device-categories/") &&
        res.request().method() === "POST" &&
        res.ok()
    );
    await page.getByRole("button", { name: /create category/i }).click();
    await createCatRes;
    await expect(page.getByText("कूलर")).toBeVisible();

    // Verify "कूलर" appears in new-job category picker directly on Step 1
    await page.goto("/jobs/new/");
    await expect(page.getByRole("button", { name: "कूलर" })).toBeVisible();

    // 7. Switch app language to Hindi and verify service type buttons in Hindi (no English)
    await page.goto("/more/");
    await page.getByRole("button", { name: /language/i }).click();
    const localePatch = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/auth/me/") &&
        res.request().method() === "PATCH" &&
        res.ok()
    );
    await page.getByRole("button", { name: /हिन्दी/i }).click();
    await localePatch;

    await page.goto("/jobs/new/");
    const resetBtn = page.getByRole("button", { name: /रीसेट/i });
    if (await resetBtn.isVisible()) {
      await resetBtn.click();
    }

    // Service type buttons and device heading are on Step 1 in Hindi
    await expect(page.getByText("सेवा का प्रकार")).toBeVisible();
    await expect(page.getByRole("button", { name: "दुकान पर" })).toBeVisible();
    await expect(page.getByRole("button", { name: "ऑन-साइट विज़िट" })).toBeVisible();
    await expect(page.getByRole("button", { name: "पिकअप और ड्रॉप" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "डिवाइस विवरण" })).toBeVisible();

    // Ensure no English UI text on Step 1
    await expect(page.getByText("Service type")).toHaveCount(0);
    await expect(page.getByText("Device Details")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /walk-in/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /on-site visit/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /pickup & drop/i })).toHaveCount(0);
  });

  test("walk-in phone job with only customer, category, model and one fault chip in <= 3 Next taps + Create", async ({
    page,
  }) => {
    const { localApiHits } = guardLocalApiRequests(page);

    await signInWithTestPhone(page, "Vikram Singh");
    await onboardShop(page, {
      name: "Vikram Mobile Care",
      shopTypeButtonName: /mobile & smartphone/i,
    });
    expect(localApiHits()).toBeGreaterThan(0);

    await page.getByRole("link", { name: /add job sheet/i }).first().click();
    await expect(page).toHaveURL(/\/jobs\/new\/?/);

    // Progress indicator shows Step 1 of 3
    await expect(page.getByText(/step 1 of 3/i)).toBeVisible();

    // Sticky bottom button >= 48px high at 360px
    const nextBtn = page.getByRole("button", { name: /^next$/i });
    const nextBox = await nextBtn.boundingBox();
    expect(nextBox?.height ?? 0).toBeGreaterThanOrEqual(48);

    // Step 1: Only customer + category + model (no brand, no color, no IMEI, no visit)
    await page.getByRole("button", { name: /new customer/i }).click();
    await page.getByLabel(/customer name/i).fill("Priya Sharma");
    await page.getByLabel(/mobile number/i).fill("5555098765");
    await page.getByRole("button", { name: /^Mobile$/i }).click();
    await page.locator("#intake-device-model").fill("iPhone 13");

    let stepTaps = 0;
    await nextBtn.click();
    stepTaps += 1;

    // Step 2: Only one fault chip (no condition, no accessories, no lock, no note)
    await expect(page.getByText(/step 2 of 3/i)).toBeVisible();
    await page.getByRole("button", { name: /display \/ screen/i }).click();
    await page.getByRole("button", { name: /^next$/i }).click();
    stepTaps += 1;

    // Step 3: No input -> tap Review
    await expect(page.getByText(/step 3 of 3/i)).toBeVisible();
    await page.getByRole("button", { name: /^review$/i }).click();
    stepTaps += 1;

    expect(stepTaps).toBeLessThanOrEqual(3);

    // Step 4 (Review): Create
    await page.getByRole("button", { name: /create job sheet/i }).click();
    await expect(page).toHaveURL(/\/jobs\/detail\/\?id=/, { timeout: 15000 });
    await expect(page.getByText("Priya Sharma")).toBeVisible();
    await expect(page.getByText(/iPhone 13/).first()).toBeVisible();
  });
});
