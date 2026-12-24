import { expect, test } from '@playwright/test';

const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:4001';

test.describe('Phase 8 Hardening (Security, PWA, A11y, threeHero Flag)', () => {
  test('serves strict security headers and valid PWA manifest & service worker', async ({
    request,
  }) => {
    const homeRes = await request.get('/');
    expect(homeRes.status()).toBe(200);
    const headers = homeRes.headers();
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['permissions-policy']).toContain('camera=()');
    expect(headers['content-security-policy']).toContain("base-uri 'self'");
    expect(headers['content-security-policy']).toContain("object-src 'none'");

    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
    const manifestJson = (await manifestRes.json()) as {
      name: string;
      short_name: string;
      start_url: string;
      display: string;
    };
    expect(manifestJson.short_name).toBe('Shabankyo');
    expect(manifestJson.start_url).toBe('/pos');
    expect(manifestJson.display).toBe('standalone');

    const swRes = await request.get('/sw.js');
    expect(swRes.status()).toBe(200);
    expect(await swRes.text()).toContain('shabankyo-shell-v2');
  });

  test('enforces WCAG 2.2 AA structural landmarks, skip link, and accessible controls on public pages', async ({
    page,
  }) => {
    for (const path of ['/', '/menu', '/reservations', '/contact']) {
      await page.goto(path);
      await expect(page.locator('header')).toBeVisible();
      await expect(page.locator('main#app')).toBeVisible();
      await expect(page.locator('footer')).toBeVisible();
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('a.skip-link')).toHaveAttribute('href', '#app');
    }
  });

  test('gates lazy Three.js hero behind threeHero feature flag and excludes it from staff routes', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    // Default seeded value: threeHero is OFF
    await page.goto('/');
    await expect(page.getByTestId('three-hero-layer')).toHaveCount(0);

    // Log in as Owner to toggle threeHero ON then restore OFF
    await page.goto('/staff/login');
    await page.getByPlaceholder('Enter 4–8 digit PIN').fill('1111');
    await page.getByRole('button', { name: 'Enter Staff Portal' }).click();
    await page.waitForURL('**/pos');

    try {
      const settingsRes = await context.request.get(`${API_URL}/api/v1/admin/settings`);
      expect(settingsRes.ok()).toBeTruthy();
      const settings = (await settingsRes.json()) as {
        featureFlags: Record<string, boolean>;
      };

      const enableRes = await context.request.put(`${API_URL}/api/v1/admin/settings`, {
        data: {
          featureFlags: { ...settings.featureFlags, threeHero: true },
        },
      });
      expect(enableRes.ok()).toBeTruthy();

      await page.goto('/');
      await expect(page.getByTestId('three-hero-layer')).toBeAttached({ timeout: 5_000 });

      // Never rendered on staff screens even when enabled
      await page.goto('/pos');
      await expect(page.getByTestId('three-hero-layer')).toHaveCount(0);
    } finally {
      const currentRes = await context.request.get(`${API_URL}/api/v1/admin/settings`);
      if (currentRes.ok()) {
        const current = (await currentRes.json()) as { featureFlags: Record<string, boolean> };
        await context.request.put(`${API_URL}/api/v1/admin/settings`, {
          data: {
            featureFlags: { ...current.featureFlags, threeHero: false },
          },
        });
      }
      await context.close();
    }
  });
});
