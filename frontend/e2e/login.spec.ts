import { test, expect } from "@playwright/test";
import {
  guardLocalApiRequests,
  onboardShop,
  resetTestUser,
  signInWithTestPhone,
} from "./helpers";

test.describe("Auth & Onboarding Smoke Test", () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test.beforeEach(() => {
    resetTestUser();
  });

  test("full flow: phone login -> verify OTP -> profile setup -> onboard shop -> home dashboard & tabs", async ({
    page,
  }) => {
    const { localApiHits } = guardLocalApiRequests(page);

    await signInWithTestPhone(page, "Ramesh Kumar");
    await onboardShop(page, { name: "Apex Mobile Clinic" });

    // Confirm API calls hit localhost:8000
    expect(localApiHits()).toBeGreaterThan(0);

    // Home Dashboard verification
    await expect(
      page.getByRole("heading", { name: /good (morning|afternoon|evening)/i })
    ).toBeVisible();

    // Verify 5 navigation tabs
    const bottomNav = page.locator("nav");
    await expect(bottomNav).toBeVisible();

    const homeTab = bottomNav.getByRole("link", { name: /home/i });
    const jobsTab = bottomNav.getByRole("link", { name: /jobs/i });
    const customersTab = bottomNav.getByRole("link", { name: /customers/i });
    const billsTab = bottomNav.getByRole("link", { name: /bills/i });
    const moreTab = bottomNav.getByRole("link", { name: /more/i });

    await expect(homeTab).toBeVisible();
    await expect(jobsTab).toBeVisible();
    await expect(customersTab).toBeVisible();
    await expect(billsTab).toBeVisible();
    await expect(moreTab).toBeVisible();

    // Verify Tab Navigation: Switch to "More" tab
    await moreTab.click();
    await expect(page).toHaveURL(/\/more\/?/);
    await expect(page.getByText(/sales & billing/i)).toBeVisible();
    await expect(page.getByText(/devices & sessions/i)).toBeVisible();

    // Switch back to "Home"
    await homeTab.click();
    await expect(page).toHaveURL(/\/home\/?/);
  });
});
