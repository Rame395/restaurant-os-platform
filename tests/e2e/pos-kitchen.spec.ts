import { expect, test } from '@playwright/test';

const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:4001';

test.describe('POS -> Kitchen SSE Order Lifecycle', () => {
  test('creates order at /pos, delivers via SSE to /kitchen <1s, transitions New->Preparing->Ready->Completed, supports Undo and Edit-after-send', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const posPage = await context.newPage();
    const kitchenPage = await context.newPage();

    // 1. Staff PIN login
    await posPage.goto('/staff/login');
    await posPage.getByPlaceholder('Enter 4–8 digit PIN').fill('1111');
    await posPage.getByRole('button', { name: 'Enter Staff Portal' }).click();
    await posPage.waitForURL('**/pos');
    await expect(posPage.getByRole('button', { name: 'Send to Kitchen' })).toBeVisible();

    // 2. Open /kitchen in parallel tab & wait for live SSE
    await kitchenPage.goto('/kitchen');
    await expect(kitchenPage.getByTestId('sse-status')).toHaveText('Live', { timeout: 10_000 });

    // 3. Create order on /pos
    await posPage.getByRole('button', { name: 'Takeaway' }).click();
    await posPage.getByRole('button', { name: /Pad Thai/ }).click();

    const t0 = Date.now();
    await posPage.getByRole('button', { name: 'Send to Kitchen' }).click();

    const toast = posPage.locator('.toast.on');
    await expect(toast).toContainText(/Order #\d+ sent to kitchen/);
    const toastText = await toast.textContent();
    const match = toastText?.match(/Order #(\d+)/);
    expect(match).toBeTruthy();
    const orderNumber = Number(match![1]);

    // 4. Appears on /kitchen New/Queued within 1s via SSE (no reload)
    const newCol = kitchenPage.getByTestId('kcol-new');
    const ticketCard = newCol.getByTestId(`kt-${orderNumber}`);
    await expect(ticketCard).toBeVisible({ timeout: 1000 });
    const latencyMs = Date.now() - t0;
    expect(latencyMs).toBeLessThan(1000);

    // 5. Transition New -> Preparing -> Ready -> Completed
    await ticketCard.getByRole('button', { name: 'Start preparing' }).click();
    const prepCol = kitchenPage.getByTestId('kcol-prep');
    await expect(prepCol.getByTestId(`kt-${orderNumber}`)).toBeVisible();

    await prepCol.getByTestId(`kt-${orderNumber}`).getByRole('button', { name: 'Mark ready' }).click();
    const readyCol = kitchenPage.getByTestId('kcol-ready');
    await expect(readyCol.getByTestId(`kt-${orderNumber}`)).toBeVisible();

    await readyCol.getByTestId(`kt-${orderNumber}`).getByRole('button', { name: 'Complete' }).click();
    const doneCol = kitchenPage.getByTestId('kcol-done');
    await expect(doneCol.getByTestId(`kt-${orderNumber}`)).toBeVisible();

    // 6. Verify OrderStatusEvent audit trail on backend
    const ordersRes = await context.request.get(`${API_URL}/api/v1/orders`);
    expect(ordersRes.ok()).toBeTruthy();
    const ordersJson = (await ordersRes.json()) as {
      orders: Array<{
        orderNumber: number;
        statusEvents: Array<{ toStatus: string }>;
      }>;
    };
    const found = ordersJson.orders.find((o) => o.orderNumber === orderNumber);
    expect(found).toBeDefined();
    expect(found!.statusEvents.map((e) => e.toStatus)).toEqual([
      'RECEIVED',
      'PREPARING',
      'READY',
      'COMPLETED',
    ]);

    // 7. Verify Undo + Edit-after-send ("UPDATED" badge)
    await posPage.getByRole('button', { name: 'Takeaway' }).click();
    await posPage.getByRole('button', { name: /Prawn Crackers/ }).click();
    await posPage.getByRole('button', { name: 'Send to Kitchen' }).click();
    const toast2Locator = posPage.locator('.toast.on');
    await expect(toast2Locator).toHaveText(new RegExp(`Order #(?!${orderNumber}\\b)\\d+ sent to kitchen`));
    const toast2 = await toast2Locator.textContent();
    const orderNumber2 = Number(toast2?.match(/Order #(\d+)/)?.[1]);

    await expect(newCol.getByTestId(`kt-${orderNumber2}`)).toBeVisible({ timeout: 2000 });
    await newCol.getByTestId(`kt-${orderNumber2}`).getByRole('button', { name: 'Start preparing' }).click();
    await expect(prepCol.getByTestId(`kt-${orderNumber2}`)).toBeVisible();

    // Undo Preparing -> New / Queued
    await prepCol.getByTestId(`kt-${orderNumber2}`).getByRole('button', { name: 'Undo' }).click();
    await expect(newCol.getByTestId(`kt-${orderNumber2}`)).toBeVisible();

    // Advance back to Preparing, then edit on POS
    await newCol.getByTestId(`kt-${orderNumber2}`).getByRole('button', { name: 'Start preparing' }).click();
    await expect(prepCol.getByTestId(`kt-${orderNumber2}`)).toBeVisible();

    await posPage.getByRole('button', { name: /Open Orders/ }).first().click();
    const orderRow = posPage.locator('tr', { hasText: `#${orderNumber2}` });
    await orderRow.getByRole('button', { name: 'Edit in till' }).click();
    await posPage.getByRole('button', { name: /Edamame Beans/ }).click();
    await posPage.getByRole('button', { name: 'Update Kitchen Order' }).click();

    const updatedCard = newCol.getByTestId(`kt-${orderNumber2}`);
    await expect(updatedCard).toBeVisible({ timeout: 2000 });
    await expect(updatedCard.getByText('UPDATED')).toBeVisible();

    await context.close();
  });
});
