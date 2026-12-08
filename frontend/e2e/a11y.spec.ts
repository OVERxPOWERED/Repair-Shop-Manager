import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { onboardShop, resetTestUser, signInWithTestPhone } from "./helpers";

test.describe("Accessibility Audits (Axe WCAG AA)", () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test.beforeAll(() => {
    resetTestUser();
  });

  test("welcome page has no serious/critical a11y violations", async ({ page }) => {
    await page.goto("/welcome/");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("button", { name: /continue with phone/i })).toBeVisible({ timeout: 30000 });
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const criticalViolations = results.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical"
    );
    expect(criticalViolations).toEqual([]);
  });

  test("login page has no serious/critical a11y violations", async ({ page }) => {
    await page.goto("/login/");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("button", { name: /get otp/i })).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const criticalViolations = results.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical"
    );
    expect(criticalViolations).toEqual([]);
  });

  test("authenticated flow: home, jobs list, job detail, and 3-step intake", async ({ page }) => {
    // 1. Log in to establish authenticated session
    await signInWithTestPhone(page, "Ramesh Kumar");
    await onboardShop(page, { name: "Apex Mobile Clinic" });

    // 2. Scan Home Page
    await expect(page).toHaveURL(/\/home\/?/);
    await page.waitForLoadState("networkidle");
    const homeResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const homeViolations = homeResults.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical"
    );
    expect(homeViolations).toEqual([]);

    // 3. Scan Jobs List Page
    await page.goto("/jobs/");
    await page.waitForLoadState("networkidle");
    const jobsResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const jobsViolations = jobsResults.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical"
    );
    expect(jobsViolations).toEqual([]);

    // 4. Scan Intake 3-step flow (Step 1, Step 2, Step 3, Review)
    await page.goto("/jobs/new/");
    await page.waitForLoadState("networkidle");
    const step1Results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      step1Results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")
    ).toEqual([]);

    // Advance to Step 2
    await page.getByRole("button", { name: /new customer/i }).click();
    await page.getByLabel(/customer name/i).fill("Asha Verma");
    await page.getByLabel(/mobile number/i).fill("5555011122");
    await page.locator("#intake-device-model").fill("Galaxy A54");
    await page.getByRole("button", { name: /^next$/i }).click();
    await expect(page.getByText(/step 2 of 3/i)).toBeVisible();

    const step2Results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      step2Results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")
    ).toEqual([]);

    // Advance to Step 3
    await page.getByRole("button", { name: /display \/ screen/i }).click();
    await page.getByRole("button", { name: /^next$/i }).click();
    await expect(page.getByText(/step 3 of 3/i)).toBeVisible();

    const step3Results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      step3Results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")
    ).toEqual([]);

    // Advance to Review
    await page.getByRole("button", { name: /^review$/i }).click();
    await expect(page.getByRole("button", { name: /create job sheet/i })).toBeVisible();

    const reviewResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      reviewResults.violations.filter((v) => v.impact === "serious" || v.impact === "critical")
    ).toEqual([]);

    // 5. Scan Job Detail Page (with empty/mock id)
    await page.goto("/jobs/detail/?id=00000000-0000-0000-0000-000000000000");
    await page.waitForLoadState("networkidle");
    const detailResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const detailViolations = detailResults.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical"
    );
    expect(detailViolations).toEqual([]);
  });
});
