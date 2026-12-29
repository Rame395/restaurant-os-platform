import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  MergeTablesRequestSchema,
  MoveTableRequestSchema,
  SeatWalkInRequestSchema,
} from '@shabankyo/shared';
import { requirePermission } from '../middleware/auth.js';
import {
  clearTable,
  getStaffFloorState,
  markReservationNoShow,
  mergeTables,
  moveTable,
  seatReservation,
  seatWalkIn,
} from '../services/reservation.service.js';
import { cancelWaitlistEntry, offerWaitlistEntryManual } from '../services/waitlist.service.js';

const FloorQuerySchema = z.object({
  date: z.string().optional(),
});

const IdParamSchema = z.object({
  id: z.string().min(1),
});

export async function registerFloorRoutes(app: FastifyInstance): Promise<void> {
  const floorGuard = requirePermission('FLOOR_BOOKINGS', 'POS_TILL', 'WAITER_PAD');

  app.get('/api/v1/floor', { preHandler: [floorGuard] }, async (request) => {
    const { date } = FloorQuerySchema.parse(request.query);
    return getStaffFloorState(request.ctx, date);
  });

  app.post(
    '/api/v1/floor/reservations/:id/seat',
    { preHandler: [floorGuard] },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      return seatReservation(request.ctx, id);
    },
  );

  app.post(
    '/api/v1/floor/reservations/:id/no-show',
    { preHandler: [floorGuard] },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      await markReservationNoShow(request.ctx, id);
      return { ok: true };
    },
  );

  app.post('/api/v1/floor/tables/:id/walk-in', { preHandler: [floorGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const { partySize } = SeatWalkInRequestSchema.parse(request.body);
    return seatWalkIn(request.ctx, id, partySize);
  });

  app.post('/api/v1/floor/tables/:id/clear', { preHandler: [floorGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    await clearTable(request.ctx, id);
    return { ok: true };
  });

  app.post('/api/v1/floor/tables/:id/move', { preHandler: [floorGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const { targetTableId } = MoveTableRequestSchema.parse(request.body);
    await moveTable(request.ctx, id, targetTableId);
    return { ok: true };
  });

  app.post('/api/v1/floor/tables/merge', { preHandler: [floorGuard] }, async (request) => {
    const { tableIds } = MergeTablesRequestSchema.parse(request.body);
    return mergeTables(request.ctx, tableIds);
  });

  app.post('/api/v1/floor/waitlist/:id/offer', { preHandler: [floorGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    return offerWaitlistEntryManual(request.ctx, id);
  });

  app.post('/api/v1/floor/waitlist/:id/cancel', { preHandler: [floorGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    await cancelWaitlistEntry(request.ctx, id);
    return { ok: true };
  });
}
