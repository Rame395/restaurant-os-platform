import { expect, test } from '@playwright/test';

const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:4001';

test.describe('Admin Portal & Reports (/admin)', () => {
  test('denies non-manager staff, toggles 86 live to /pos, manages promos, exports CSV report, and records AuditLog', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    // 1. Waiter (PIN 3333) is blocked from /admin and /api/v1/admin/menu returns 403
    const waiterCtx = await browser.newContext();
    const waiterPage = await waiterCtx.newPage();
    await waiterPage.goto('/staff/login');
    const waiterSelect = waiterPage.locator('select');
    await expect(waiterSelect).toBeVisible();
    await waiterSelect.selectOption({ label: 'Front Waiter (WAITER)' });
    await waiterPage.getByPlaceholder('Enter 4–8 digit PIN').fill('3333');
    await waiterPage.getByRole('button', { name: 'Enter Staff Portal' }).click();
    await waiterPage.waitForURL('**/waiter');
    await expect(waiterPage.getByRole('link', { name: 'Admin' })).toHaveCount(0);

    await waiterPage.goto('/admin');
    await expect(waiterPage.getByTestId('admin-denied')).toBeVisible({ timeout: 10_000 });
    const deniedRes = await waiterCtx.request.get(`${API_URL}/api/v1/admin/menu`);
    expect(deniedRes.status()).toBe(403);
    await waiterCtx.close();

    // 2. Owner (PIN 1111) accesses /admin & /pos
    const ownerCtx = await browser.newContext();
    const adminPage = await ownerCtx.newPage();
    const posPage = await ownerCtx.newPage();

    await adminPage.goto('/staff/login');
    await adminPage.getByPlaceholder('Enter 4–8 digit PIN').fill('1111');
    await adminPage.getByRole('button', { name: 'Enter Staff Portal' }).click();
    await adminPage.waitForURL('**/pos');

    await posPage.goto('/pos');
    await expect(posPage.getByRole('button', { name: /Prawn Crackers/ })).toBeVisible({
      timeout: 10_000,
    });

    await adminPage.goto('/admin');
    const toggleBtn = adminPage.getByTestId('toggle-86-prawn-crackers');
    await expect(toggleBtn).toHaveText('AVAILABLE', { timeout: 10_000 });

    // 3. 86 Prawn Crackers -> disappears from /pos grid live -> restore to Available
    await toggleBtn.click();
    await expect(toggleBtn).toHaveText("86'D", { timeout: 5_000 });
    await expect(posPage.getByRole('button', { name: /Prawn Crackers/ })).toBeHidden({
      timeout: 5_000,
    });

    await toggleBtn.click();
    await expect(toggleBtn).toHaveText('AVAILABLE', { timeout: 5_000 });
    await expect(posPage.getByRole('button', { name: /Prawn Crackers/ })).toBeVisible({
      timeout: 5_000,
    });

    // 4. Promos CRUD: create E2ETEST20 -> verify -> delete
    await adminPage.getByRole('tab', { name: 'Promos & Offers' }).click();
    await adminPage.getByPlaceholder('SUMMER20').fill('E2ETEST20');
    await adminPage.getByRole('button', { name: 'Create promo' }).click();
    await expect(adminPage.getByTestId('delete-promo-E2ETEST20')).toBeVisible({ timeout: 5_000 });
    await adminPage.getByTestId('delete-promo-E2ETEST20').click();
    await expect(adminPage.getByTestId('delete-promo-E2ETEST20')).toBeHidden({ timeout: 5_000 });

    // 5. Reports Daily/Weekly & CSV Export endpoint
    await adminPage.getByRole('tab', { name: 'Reports' }).click();
    await expect(adminPage.getByTestId('admin-reports')).toBeVisible({ timeout: 10_000 });
    await adminPage.getByRole('button', { name: 'Weekly', exact: true }).click();
    await expect(adminPage.getByTestId('admin-reports')).toContainText('Paid Revenue (weekly)');

    const csvRes = await ownerCtx.request.get(`${API_URL}/api/v1/admin/reports/csv?period=weekly`);
    expect(csvRes.status()).toBe(200);
    expect(csvRes.headers()['content-type']).toContain('text/csv');
    const csvText = await csvRes.text();
    expect(csvText).toContain('Total Paid Revenue');

    // 6. Audit Log viewer shows MENU_ITEM_86_TOGGLED
    await adminPage.getByRole('tab', { name: 'Audit Log' }).click();
    await expect(adminPage.getByTestId('audit-table')).toContainText('MENU_ITEM_86_TOGGLED', {
      timeout: 10_000,
    });

    await ownerCtx.close();
  });
});
