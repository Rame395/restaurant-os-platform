import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const CONCURRENCY = 50;

async function main() {
  process.chdir('D:/UK_Resturant/backend');

  const { loadEnv, resetEnvCacheForTest } = await import(
    pathToFileURL('D:/UK_Resturant/backend/src/config/env.ts').href
  );
  resetEnvCacheForTest();
  loadEnv();

  const { buildApp } = await import(pathToFileURL('D:/UK_Resturant/backend/src/app.ts').href);
  const { closeAllTenantDbs } = await import(
    pathToFileURL('D:/UK_Resturant/backend/src/tenant/db-factory.ts').href
  );
  const { closeControlDb } = await import(
    pathToFileURL('D:/UK_Resturant/backend/src/tenant/control-db.ts').href
  );
  const { PrismaClient } = await import(
    pathToFileURL('D:/UK_Resturant/backend/src/generated/tenant-client/index.js').href
  );

  const app = await buildApp();
  await app.listen({ port: 4002, host: '127.0.0.1' });

  const tenantDb = new PrismaClient({
    datasources: { db: { url: process.env.DEFAULT_TENANT_DATABASE_URL } },
  });

  const beforeSeq = await tenantDb.orderSequence.findUnique({ where: { id: 'default' } });
  const baselineOrderNo = beforeSeq?.lastNumber ?? 1042;
  const createdIds: string[] = [];

  try {
    const menuRes = await fetch('http://127.0.0.1:4002/api/v1/menu');
    assert.equal(menuRes.status, 200, 'Expected /api/v1/menu to return 200');
    const menuJson = (await menuRes.json()) as {
      categories: Array<{
        items: Array<{ id: string; name: string; priceMinor: number | null; isAvailable: boolean }>;
      }>;
    };
    const pricedDish = menuJson.categories
      .flatMap((c) => c.items)
      .find((i) => i.isAvailable && i.priceMinor != null);
    assert.ok(pricedDish, 'Expected at least one available priced menu item');

    console.log(
      `Launching ${CONCURRENCY} concurrent POST /api/v1/orders/online requests for "${pricedDish.name}"...`,
    );
    const tStart = performance.now();

    const results = await Promise.all(
      Array.from({ length: CONCURRENCY }, async (_, idx) => {
        const t0 = performance.now();
        const res = await fetch('http://127.0.0.1:4002/api/v1/orders/online', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'COLLECTION',
            guestName: `Load Guest ${idx + 1}`,
            guestPhone: '07700900111',
            lines: [
              {
                menuItemId: pricedDish.id,
                qty: 1,
                selectedOptionIds: [],
              },
            ],
          }),
        });
        const elapsedMs = performance.now() - t0;
        const body = (await res.json()) as { orderId?: string; orderNumber?: number; message?: string };
        return { idx, status: res.status, elapsedMs, body };
      }),
    );

    const totalMs = performance.now() - tStart;
    for (const r of results) {
      if (r.body?.orderId) createdIds.push(r.body.orderId);
    }

    const failures = results.filter((r) => r.status !== 201);
    assert.equal(
      failures.length,
      0,
      `Expected all ${CONCURRENCY} orders to return 201, failures: ${JSON.stringify(failures.slice(0, 3))}`,
    );

    const orderNumbers = new Set<number>();
    for (const r of results) {
      assert.ok(r.body.orderId, 'Missing orderId');
      assert.ok(typeof r.body.orderNumber === 'number', 'Missing orderNumber');
      orderNumbers.add(r.body.orderNumber);
    }

    assert.equal(
      orderNumbers.size,
      CONCURRENCY,
      `Expected ${CONCURRENCY} unique sequential order numbers, got ${orderNumbers.size}`,
    );

    const latencies = results.map((r) => r.elapsedMs).sort((a, b) => a - b);
    const avgMs = latencies.reduce((s, x) => s + x, 0) / latencies.length;
    const p95Ms = latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))]!;
    const maxMs = latencies[latencies.length - 1]!;

    console.log(
      `PASSED: ${CONCURRENCY}/${CONCURRENCY} concurrent orders created cleanly in ${totalMs.toFixed(0)}ms total (avg ${avgMs.toFixed(1)}ms, p95 ${p95Ms.toFixed(1)}ms, max ${maxMs.toFixed(1)}ms).`,
    );
  } finally {
    if (createdIds.length > 0) {
      await tenantDb.order.deleteMany({ where: { id: { in: createdIds } } });
    }
    await tenantDb.orderSequence.updateMany({
      where: { id: 'default' },
      data: { lastNumber: baselineOrderNo },
    });
    await tenantDb.$disconnect();

    await app.close();
    await closeAllTenantDbs();
    await closeControlDb();
  }
}

main().catch((err) => {
  console.error('Load test failed:', err);
  process.exit(1);
});
