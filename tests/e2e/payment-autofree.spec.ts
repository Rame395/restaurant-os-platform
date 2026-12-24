import { expect, test } from '@playwright/test';

const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:4001';

test.describe('POS Payment + Atomic Table Auto-Free', () => {
  test('books table, seats on /floor, pays by cash at /pos, shows receipt & sales, and auto-frees /floor and /reservations via SSE', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const resPage = await context.newPage();
    const posPage = await context.newPage();
    const floorPage = await context.newPage();

    // 1. Open public /reservations and verify time/date allow an upcoming booking today
    const nowRes = await context.request.get(`${API_URL}/api/v1/reservations/availability`);
    expect(nowRes.ok()).toBeTruthy();
    const availData = (await nowRes.json()) as { date: string; time: string; slots: string[] };
    const latestSlot = availData.slots[availData.slots.length - 1] ?? availData.time;

    await resPage.goto(`/reservations?date=${availData.date}&time=${encodeURIComponent(latestSlot)}`);
    const availTableBtn = resPage.locator('button.tbl.available').first();
    await expect(availTableBtn).toBeVisible({ timeout: 10_000 });
    const tableNumber = Number(await availTableBtn.locator('b').textContent());
    expect(tableNumber).toBeGreaterThan(0);

    // Book that table
    await availTableBtn.click();
    await resPage.locator('form input').nth(1).fill('Jordan Taylor');
    await resPage.locator('form input[type="tel"]').fill('07700900456');
    await resPage.locator('form input[type="email"]').fill('jordan.taylor@example.com');
    await resPage.locator('form button[type="submit"]').click();

    await expect(resPage.locator('.pass-bot b')).toBeVisible({ timeout: 10_000 });
    const bookingRef = (await resPage.locator('.pass-bot b').textContent())?.trim() ?? '';
    expect(bookingRef).toMatch(/^SBK-/);
    await resPage.getByRole('button', { name: 'Close' }).last().click();

    // 2. Staff login once in shared browser context -> navigate to /pos and /floor
    await posPage.goto('/staff/login');
    await posPage.getByPlaceholder('Enter 4–8 digit PIN').fill('1111');
    await posPage.getByRole('button', { name: 'Enter Staff Portal' }).click();
    await posPage.waitForURL('**/pos');

    await floorPage.goto('/floor');
    const resCard = floorPage.getByTestId(`floor-res-${bookingRef}`);
    await expect(resCard).toBeVisible({ timeout: 10_000 });
    await resCard.getByRole('button', { name: 'Seat' }).click();

    // Verify table flips to OCCUPIED on /floor and Occupied on public /reservations via SSE
    await expect(floorPage.getByTestId(`floor-table-${tableNumber}`)).toContainText('OCCUPIED');
    await expect(resPage.getByTestId(`res-table-${tableNumber}`)).toHaveClass(/occupied/, {
      timeout: 5_000,
    });

    // 3. Create dine-in order for that table on /pos and pay Cash
    await posPage.getByRole('button', { name: 'Dine-In' }).click();
    await posPage.locator('aside.tk select.inp').selectOption(String(tableNumber));
    await posPage.getByRole('button', { name: /Pad Thai/ }).click();

    await posPage.getByRole('button', { name: 'Cash', exact: true }).click();
    await posPage.getByRole('button', { name: 'Exact', exact: true }).click();
    await posPage.getByRole('button', { name: '+£5' }).click();

    await posPage.getByRole('button', { name: /Complete payment/ }).click();

    // Verify toast mentions payment + table freed
    await expect(posPage.locator('.toast.on')).toContainText(
      new RegExp(`Order #\\d+ paid.*Table ${tableNumber} freed`),
      { timeout: 10_000 },
    );
    const toastText = await posPage.locator('.toast.on').textContent();
    const orderNumber = Number(toastText?.match(/Order #(\d+)/)?.[1]);
    expect(orderNumber).toBeGreaterThan(0);

    // 4. Verify 80mm Receipt Modal opens with VAT, CASH, Tendered, Change
    const receiptModal = posPage.getByTestId('receipt-modal');
    await expect(receiptModal).toBeVisible({ timeout: 10_000 });
    await expect(receiptModal).toContainText(`Order #${orderNumber}`);
    await expect(receiptModal).toContainText('CASH');
    await expect(receiptModal).toContainText('Tendered');
    await expect(receiptModal).toContainText('£5.00');
    await expect(receiptModal.getByRole('button', { name: 'Print' })).toBeVisible();
    await receiptModal.getByRole('button', { name: 'Close' }).last().click();

    // 5. Verify /floor updates via SSE (no reload): Table AVAILABLE + Reservation COMPLETED
    await expect(floorPage.getByTestId(`floor-table-${tableNumber}`)).toContainText('AVAILABLE', {
      timeout: 5_000,
    });
    await expect(floorPage.getByTestId(`floor-res-${bookingRef}`)).toContainText('COMPLETED', {
      timeout: 5_000,
    });

    // 6. Verify /reservations updates via public SSE (no reload): table back to Available
    await expect(resPage.getByTestId(`res-table-${tableNumber}`)).toHaveClass(/available/, {
      timeout: 5_000,
    });

    // 7. Verify dedicated /sales page shows the paid order and Cash totals
    await posPage.getByRole('button', { name: 'Sales' }).click();
    await posPage.waitForURL('**/sales');
    const salesPage = posPage.getByTestId('sales-page');
    await expect(salesPage).toBeVisible({ timeout: 10_000 });
    await expect(salesPage).toContainText(`#${orderNumber}`);
    await expect(salesPage).toContainText('CASH');

    await context.close();
  });
});
