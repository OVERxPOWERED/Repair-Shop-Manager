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

  test("authenticated flow: home, jobs list, job detail, and intake step 1", async ({ page }) => {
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

    // 4. Scan Intake Step 1 Page
    await page.goto("/jobs/new/");
    await page.waitForLoadState("networkidle");
    const intakeResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const intakeViolations = intakeResults.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical"
    );
    expect(intakeViolations).toEqual([]);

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
