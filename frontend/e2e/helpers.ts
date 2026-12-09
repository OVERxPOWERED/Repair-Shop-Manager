import { execFileSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";

export const TEST_DB_URL =
  process.env.DATABASE_URL ||
  "postgres://fixpro_user:fixpro_dev_password@localhost:5432/fixpro_migtest";

export const TEST_PHONE = "+919999999999";
export const TEST_PHONE_DIGITS = "9999999999";
export const TEST_OTP = "123456";

/**
 * Deletes all test user / organization / shop rows for the given E.164 phone
 * from the throwaway fixpro_migtest database so specs are independent and re-runnable.
 */
export function resetTestUser(phone: string = TEST_PHONE): void {
  const pythonScript = `
from django.db import connection
from django.utils import timezone

phone = ${JSON.stringify(phone)}
with connection.cursor() as cur:
    cur.execute("SELECT id FROM accounts_user WHERE phone = %s", [phone])
    user_ids = [r[0] for r in cur.fetchall()]
    if user_ids:
        cur.execute("DELETE FROM core_idempotencyrecord WHERE user_id = ANY(%s)", [user_ids])
        cur.execute(
            "DELETE FROM token_blacklist_blacklistedtoken WHERE token_id IN (SELECT id FROM token_blacklist_outstandingtoken WHERE user_id = ANY(%s))",
            [user_ids],
        )
        cur.execute("DELETE FROM token_blacklist_outstandingtoken WHERE user_id = ANY(%s)", [user_ids])
        cur.execute("DELETE FROM accounts_userdevice WHERE user_id = ANY(%s)", [user_ids])
        cur.execute("DELETE FROM tenancy_membership WHERE user_id = ANY(%s)", [user_ids])
        cur.execute(
            "SELECT EXISTS (SELECT 1 FROM audit_auditlog WHERE actor_id = ANY(%s))",
            [user_ids],
        )
        has_audit = cur.fetchone()[0]
        if has_audit:
            # audit_auditlog is append-only; detach phone so the next test run starts fresh
            cur.execute(
                "UPDATE accounts_user SET phone = NULL, is_active = FALSE, deleted_at = %s WHERE id = ANY(%s)",
                [timezone.now(), user_ids],
            )
        else:
            cur.execute("SELECT id FROM tenancy_organization WHERE owner_user_id = ANY(%s)", [user_ids])
            org_ids = [r[0] for r in cur.fetchall()]
            if org_ids:
                cur.execute("SELECT id FROM tenancy_shop WHERE organization_id = ANY(%s)", [org_ids])
                shop_ids = [r[0] for r in cur.fetchall()]
                if shop_ids:
                    for tbl in [
                        "pos_salereturnline",
                        "pos_salereturn",
                        "pos_saleline",
                        "pos_sale",
                        "pos_salecounter",
                        "inventory_stockpurchaseline",
                        "inventory_stockpurchase",
                        "inventory_pricehistory",
                        "inventory_stockmovement",
                        "inventory_itemcompatibility",
                        "inventory_demand",
                        "inventory_item",
                        "inventory_supplier",
                        "inventory_itemcategory",
                        "khata_customerledgerentry",
                        "khata_expense",
                        "khata_recurringexpense",
                        "khata_cashregistersession",
                        "khata_expensecategory",
                        "billing_invoiceseries",
                        "messaging_messagetemplate",
                        "jobs_jobcounter",
                        "devices_devicecategory",
                        "tenancy_accessoryoption",
                        "tenancy_shopbrand",
                        "tenancy_invite",
                        "tenancy_membership",
                    ]:
                        cur.execute(f"DELETE FROM {tbl} WHERE shop_id = ANY(%s)", [shop_ids])
                    cur.execute("DELETE FROM tenancy_shop WHERE id = ANY(%s)", [shop_ids])
                cur.execute("DELETE FROM tenancy_role WHERE organization_id = ANY(%s)", [org_ids])
                cur.execute("DELETE FROM tenancy_organization WHERE id = ANY(%s)", [org_ids])
            cur.execute("DELETE FROM accounts_accountdeletionrequest WHERE user_id = ANY(%s)", [user_ids])
            cur.execute("DELETE FROM accounts_user_groups WHERE user_id = ANY(%s)", [user_ids])
            cur.execute("DELETE FROM accounts_user_user_permissions WHERE user_id = ANY(%s)", [user_ids])
            cur.execute("DELETE FROM accounts_user WHERE id = ANY(%s)", [user_ids])
    cur.execute("DELETE FROM accounts_otpchallenge WHERE phone = %s", [phone])
`.trim();

  execFileSync("../backend/.venv/bin/python", ["../backend/manage.py", "shell", "-c", pythonScript], {
    env: {
      ...process.env,
      DATABASE_URL: TEST_DB_URL,
      DJANGO_SETTINGS_MODULE: "config.settings.dev",
    },
    stdio: "pipe",
  });
}

/**
 * Attaches a listener that fails if any API request hits a remote server (e.g. onrender.com)
 * and confirms local API calls go to localhost:8000.
 */
export function guardLocalApiRequests(page: Page): { localApiHits: () => number } {
  let count = 0;
  page.on("request", (req) => {
    const url = req.url();
    if (url.includes("onrender.com")) {
      throw new Error(`Unexpected remote API request to onrender.com: ${url}`);
    }
    if (url.startsWith("http://localhost:8000/api/")) {
      count += 1;
    }
  });
  return { localApiHits: () => count };
}

/**
 * Signs in via Welcome -> Phone Login -> OTP Verify -> Profile Setup (if shown).
 */
export async function signInWithTestPhone(
  page: Page,
  userName: string = "Ramesh Kumar"
): Promise<void> {
  await page.goto("/welcome/");
  await expect(page).toHaveTitle(/FixPro/);
  await page.waitForLoadState("domcontentloaded");

  const continueBtn = page.getByRole("button", { name: /continue with phone/i });
  await expect(continueBtn).toBeVisible();
  await continueBtn.click();

  await expect(page).toHaveURL(/\/login\/?/);

  const nineBtn = page.getByRole("button", { name: "9", exact: true });
  await expect(nineBtn).toBeVisible();
  for (let i = 0; i < 10; i++) {
    await nineBtn.click();
  }

  const getOtpBtn = page.getByRole("button", { name: /get otp/i });
  await expect(getOtpBtn).toBeEnabled();
  await getOtpBtn.click();

  await expect(page).toHaveURL(/\/verify\/?/);

  const firstOtpInput = page.locator('input[type="text"]').first();
  await expect(firstOtpInput).toBeVisible();
  await firstOtpInput.focus();
  await page.keyboard.type(TEST_OTP);

  await page
    .waitForURL(/\/(profile-setup|onboarding|home)\/?/, { timeout: 15000 })
    .catch(async () => {
      const verifyBtn = page.getByRole("button", { name: /verify otp/i });
      if (await verifyBtn.isEnabled()) {
        await verifyBtn.click();
      }
    });

  await page.waitForURL(/\/(profile-setup|onboarding|home)\/?/, { timeout: 15000 });

  if (page.url().includes("/profile-setup")) {
    const nameInput = page.locator("#name");
    await expect(nameInput).toBeVisible();
    await nameInput.fill(userName);
    const continueProfile = page.getByRole("button", { name: /continue/i });
    await continueProfile.click();
    await page.waitForURL(/\/(onboarding|home)\/?/, { timeout: 15000 });
  }
}

export async function onboardShop(
  page: Page,
  options: {
    name: string;
    shopTypeButtonName?: RegExp;
    city?: string;
    pincode?: string;
    state?: RegExp;
  }
): Promise<void> {
  if (page.url().includes("/onboarding/choice")) {
    const ownerCard = page.getByText(/i own a repair shop/i);
    await expect(ownerCard).toBeVisible();
    await ownerCard.click();
    await expect(page).toHaveURL(/\/onboarding\/?$/);
  }

  if (page.url().includes("/onboarding")) {
    const shopNameInput = page.locator('input[name="name"]');
    await expect(shopNameInput).toBeVisible();
    await shopNameInput.fill(options.name);

    if (options.shopTypeButtonName) {
      const typeBtn = page.getByRole("button", { name: options.shopTypeButtonName });
      await expect(typeBtn).toBeVisible();
      await typeBtn.click();
    }

    await page.getByRole("button", { name: /next/i }).click();

    const pincodeInput = page.locator("#pincode");
    await expect(pincodeInput).toBeVisible();
    await pincodeInput.fill(options.pincode ?? "452001");
    await page.locator("#city").fill(options.city ?? "Indore");

    const stateTrigger = page.locator('button[role="combobox"]');
    await expect(stateTrigger).toBeVisible();
    await stateTrigger.click();
    const stateOption = page.getByRole("option", { name: options.state ?? /Madhya Pradesh/i });
    await expect(stateOption).toBeVisible();
    await stateOption.click();

    await page.getByRole("button", { name: /next/i }).click();

    const createShopBtn = page.getByRole("button", { name: /create my shop/i });
    await expect(createShopBtn).toBeVisible();
    await createShopBtn.click();

    const goToHomeBtn = page.getByRole("button", { name: /go to dashboard/i });
    await expect(goToHomeBtn).toBeVisible({ timeout: 15000 });
    await goToHomeBtn.click();
  }

  await expect(page).toHaveURL(/\/home\/?/, { timeout: 15000 });
}
