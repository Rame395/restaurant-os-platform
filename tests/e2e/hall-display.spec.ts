import { expect, test } from '@playwright/test';

const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:4001';
const DEV_DISPLAY_TOKEN = 'sbk_disp_dev_shabankyo_hall_0001';

test.describe('Customer Hall Display (/display)', () => {
  test('enforces device token auth, shows idle promos, tracks Preparing->Ready without PII, and survives flaky network drops', async ({
    browser,
  }) => {
    const tvContext = await browser.newContext();
    const staffContext = await browser.newContext();
    const dispPage = await tvContext.newPage();
    const posPage = await staffContext.newPage();
    const kitchenPage = await staffContext.newPage();

    // 1. Invalid token shows pairing error & zero order data
    await dispPage.goto('/display?token=invalid_device_token');
    await expect(dispPage.getByTestId('pairing-error')).toBeVisible({ timeout: 10_000 });
    await expect(dispPage.getByTestId('display-pairing')).toBeVisible();

    // 2. Valid token opens in Idle / Promo mode when no active orders exist
    await dispPage.goto(`/display?token=${DEV_DISPLAY_TOKEN}`);
    await expect(dispPage.getByTestId('disp-idle')).toBeVisible({ timeout: 10_000 });
    await expect(dispPage.getByTestId('disp-idle')).toContainText('SHABANKYO10');

    // 3. Log in staff on /pos and /kitchen
    await posPage.goto('/staff/login');
    await posPage.getByPlaceholder('Enter 4–8 digit PIN').fill('1111');
    await posPage.getByRole('button', { name: 'Enter Staff Portal' }).click();
    await posPage.waitForURL('**/pos');

    await kitchenPage.goto('/kitchen');
    await expect(kitchenPage.getByTestId('sse-status')).toHaveText('Live', { timeout: 10_000 });

    // 4. Create Dine-In order (Table 5, guest "Maya Patel")
    await posPage.getByRole('button', { name: 'Dine-In' }).click();
    await posPage.locator('aside.tk select.inp').selectOption('5');
    await posPage.getByLabel('Guest name').fill('Maya Patel');
    await posPage.getByRole('button', { name: /Pad Thai/ }).click();
    await posPage.getByRole('button', { name: 'Send to Kitchen' }).click();

    await expect(posPage.locator('.toast.on')).toContainText(/Order #\d+ sent to kitchen/);
    const toast1 = await posPage.locator('.toast.on').textContent();
    const orderNo1 = Number(toast1?.match(/Order #(\d+)/)?.[1]);
    expect(orderNo1).toBeGreaterThan(0);

    // 5. /display exits idle mode via SSE and displays ONLY order number, Table 5, and initial "M." (never full name)
    const prepCol = dispPage.getByTestId('disp-col-preparing');
    const dispCard1 = prepCol.getByTestId(`disp-ord-${orderNo1}`);
    await expect(dispCard1).toBeVisible({ timeout: 5_000 });
    await expect(dispCard1).toContainText('Table 5');
    await expect(dispCard1).toContainText('M.');
    await expect(dispPage.locator('body')).not.toContainText(/Maya|Patel/);

    // 6. Advance order 1 on /kitchen -> PREPARING -> READY
    const kt1New = kitchenPage.getByTestId('kcol-new').getByTestId(`kt-${orderNo1}`);
    await kt1New.getByRole('button', { name: 'Start preparing' }).click();
    const kt1Prep = kitchenPage.getByTestId('kcol-prep').getByTestId(`kt-${orderNo1}`);
    await expect(kt1Prep).toBeVisible();
    await kt1Prep.getByRole('button', { name: 'Mark ready' }).click();

    const readyCol = dispPage.getByTestId('disp-col-ready');
    const dispReady1 = readyCol.getByTestId(`disp-ord-${orderNo1}`);
    await expect(dispReady1).toBeVisible({ timeout: 5_000 });
    await expect(dispReady1).toHaveAttribute('data-highlighted', 'true');

    // 7. Simulate flaky network drop on /display SSE + board fetches
    const abortHandler = (route: import('@playwright/test').Route) => route.abort('failed');
    await dispPage.route(`${API_URL}/api/v1/realtime/display*`, abortHandler);
    await dispPage.route(`${API_URL}/api/v1/display/board*`, abortHandler);

    // Trigger immediate offline signal + verify "Reconnecting..." state shows while existing board stays visible
    await dispPage.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(dispPage.getByTestId('display-status')).toContainText('Reconnecting', {
      timeout: 5_000,
    });

    // While /display is disconnected: complete Order 1 and create + ready Order 2 ("Liam Cho")
    const kt1Ready = kitchenPage.getByTestId('kcol-ready').getByTestId(`kt-${orderNo1}`);
    await kt1Ready.getByRole('button', { name: 'Complete' }).click();
    await expect(kitchenPage.getByTestId('kcol-done').getByTestId(`kt-${orderNo1}`)).toBeVisible();

    await posPage.getByRole('button', { name: 'Takeaway' }).click();
    await posPage.getByLabel('Guest name').fill('Liam Cho');
    await posPage.getByRole('button', { name: /Prawn Crackers/ }).click();
    await posPage.getByRole('button', { name: 'Send to Kitchen' }).click();

    const toastLocator2 = posPage.locator('.toast.on');
    await expect(toastLocator2).toHaveText(new RegExp(`Order #(?!${orderNo1}\\b)\\d+ sent to kitchen`));
    const toast2 = await toastLocator2.textContent();
    const orderNo2 = Number(toast2?.match(/Order #(\d+)/)?.[1]);

    const kt2New = kitchenPage.getByTestId('kcol-new').getByTestId(`kt-${orderNo2}`);
    await expect(kt2New).toBeVisible();
    await kt2New.getByRole('button', { name: 'Start preparing' }).click();
    const kt2Prep = kitchenPage.getByTestId('kcol-prep').getByTestId(`kt-${orderNo2}`);
    await expect(kt2Prep).toBeVisible();
    await kt2Prep.getByRole('button', { name: 'Mark ready' }).click();

    // 8. Restore network -> verify automatic reconnect and fresh state with zero manual reload
    await dispPage.unroute(`${API_URL}/api/v1/realtime/display*`, abortHandler);
    await dispPage.unroute(`${API_URL}/api/v1/display/board*`, abortHandler);
    await dispPage.evaluate(() => window.dispatchEvent(new Event('online')));

    await expect(dispPage.getByTestId('display-status')).toBeHidden({ timeout: 10_000 });
    await expect(dispPage.getByTestId(`disp-ord-${orderNo1}`)).toBeHidden({ timeout: 10_000 });

    const dispReady2 = readyCol.getByTestId(`disp-ord-${orderNo2}`);
    await expect(dispReady2).toBeVisible({ timeout: 10_000 });
    await expect(dispReady2).toContainText('Takeaway');
    await expect(dispReady2).toContainText('L.');
    await expect(dispPage.locator('body')).not.toContainText(/Liam|Cho/);

    await tvContext.close();
    await staffContext.close();
  });
});
