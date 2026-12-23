import type { Prisma } from '../generated/tenant-client/index.js';
import { ValidationError } from './errors.js';
import type { RequestContext } from '../tenant/context.js';

interface StockCandidate {
  id: string;
  name: string;
  stockRemaining?: number | null;
}

/**
 * Validates and decrements `stockRemaining` inside a Prisma transaction for any ordered
 * items with portion tracking enabled. Automatically marks an item unavailable ("86'd")
 * and records an `AuditLog` entry when remaining portions reach zero.
 */
export async function decrementStockForOrder(
  tx: Prisma.TransactionClient | Record<string, unknown>,
  ctx: RequestContext,
  requestedLines: ReadonlyArray<{ menuItemId: string; qty: number }>,
  itemMap: ReadonlyMap<string, StockCandidate>,
): Promise<string[]> {
  const dbTx = tx as {
    menuItem?: {
      findMany?: (args: {
        where: { id: { in: string[] } };
        select: { id: boolean; slug: boolean; name: boolean; stockRemaining: boolean };
      }) => Promise<Array<{ id: string; slug: string; name: string; stockRemaining: number | null }>>;
      update?: (args: {
        where: { id: string };
        data: { stockRemaining: number; isAvailable?: boolean };
      }) => Promise<unknown>;
    };
    auditLog?: {
      create?: (args: unknown) => Promise<unknown>;
    };
  };

  const qtyByTrackedId = new Map<string, number>();
  for (const line of requestedLines) {
    const item = itemMap.get(line.menuItemId);
    if (item && item.stockRemaining != null) {
      qtyByTrackedId.set(item.id, (qtyByTrackedId.get(item.id) ?? 0) + line.qty);
    }
  }

  if (qtyByTrackedId.size === 0 || !dbTx.menuItem?.findMany || !dbTx.menuItem?.update) {
    return [];
  }

  const trackedRows = await dbTx.menuItem.findMany({
    where: { id: { in: Array.from(qtyByTrackedId.keys()) } },
    select: { id: true, slug: true, name: true, stockRemaining: true },
  });

  const auto86Slugs: string[] = [];

  for (const row of trackedRows) {
    if (row.stockRemaining == null) continue;
    const needed = qtyByTrackedId.get(row.id) ?? 0;
    if (needed <= 0) continue;
    if (row.stockRemaining < needed) {
      throw new ValidationError(
        `Only ${row.stockRemaining} portion(s) of "${row.name}" left in stock`,
      );
    }
    const nextStock = row.stockRemaining - needed;
    const hitZero = nextStock === 0;

    await dbTx.menuItem.update({
      where: { id: row.id },
      data: {
        stockRemaining: nextStock,
        ...(hitZero ? { isAvailable: false } : {}),
      },
    });

    if (hitZero) {
      auto86Slugs.push(row.slug);
      if (dbTx.auditLog?.create) {
        await dbTx.auditLog.create({
          data: {
            actorId: ctx.user?.id ?? null,
            actorEmail: ctx.user?.email ?? null,
            action: 'MENU_ITEM_AUTO_86',
            entityType: 'MenuItem',
            entityId: row.id,
            ip: ctx.ip,
            details: { slug: row.slug, name: row.name, decrementedBy: needed },
          },
        });
      }
    }
  }

  return auto86Slugs;
}
