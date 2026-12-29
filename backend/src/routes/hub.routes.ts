import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  FeedbackStatusSchema,
  HubEnrollRequestSchema,
  HubFeedbackRequestSchema,
  PosLoyaltyRedeemRequestSchema,
  PosLoyaltyStampRequestSchema,
  UpdateFeedbackStatusRequestSchema,
} from '@shabankyo/shared';
import { requirePermission } from '../middleware/auth.js';
import {
  awardLoyaltyStamp,
  buildWifiMobileConfigXml,
  enrollOrGetMember,
  getMemberPassByCode,
  getPublicHubData,
  listAdminFeedback,
  lookupLoyaltyMembers,
  redeemLoyaltyReward,
  submitGuestFeedback,
  updateAdminFeedbackStatus,
} from '../services/hub.service.js';

const CodeParamSchema = z.object({ code: z.string().min(2).max(24) });
const IdParamSchema = z.object({ id: z.string().min(1) });
const LookupQuerySchema = z.object({ q: z.string().max(120).default('') });
const AdminFeedbackQuerySchema = z.object({
  status: FeedbackStatusSchema.optional(),
});

export async function registerHubRoutes(app: FastifyInstance): Promise<void> {
  const posGuard = requirePermission('POS_TILL', 'WAITER_PAD');
  const adminGuard = requirePermission('ADMIN_REPORTS_FEEDBACK');

  /* ---------- Public Guest Hub Endpoints ---------- */

  app.get('/api/v1/hub/public', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return getPublicHubData(request.ctx);
  });

  app.post(
    '/api/v1/hub/enroll',
    {
      config: {
        rateLimit: {
          max: 20,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const body = HubEnrollRequestSchema.parse(request.body);
      const pass = await enrollOrGetMember(request.ctx, body);
      return reply.status(201).send(pass);
    },
  );

  app.get(
    '/api/v1/hub/pass/:code',
    {
      config: {
        rateLimit: {
          max: 60,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { code } = CodeParamSchema.parse(request.params);
      return getMemberPassByCode(request.ctx, code);
    },
  );

  app.get(
    '/api/v1/hub/wifi.mobileconfig',
    {
      config: {
        rateLimit: {
          max: 30,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const { filename, xml } = await buildWifiMobileConfigXml(request.ctx);
      reply.header('Content-Type', 'application/x-apple-aspen-config; charset=utf-8');
      reply.header('Content-Disposition', `attachment; filename="${filename}"`);
      reply.header('Cache-Control', 'no-store');
      return reply.send(xml);
    },
  );

  app.post(
    '/api/v1/hub/feedback',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const body = HubFeedbackRequestSchema.parse(request.body);
      const result = await submitGuestFeedback(request.ctx, body);
      return reply.status(201).send(result);
    },
  );

  /* ---------- POS Staff Loyalty Endpoints ---------- */

  app.get('/api/v1/pos/loyalty/lookup', { preHandler: [posGuard] }, async (request) => {
    const { q } = LookupQuerySchema.parse(request.query);
    return lookupLoyaltyMembers(request.ctx, q);
  });

  app.post('/api/v1/pos/loyalty/stamp', { preHandler: [posGuard] }, async (request) => {
    const body = PosLoyaltyStampRequestSchema.parse(request.body);
    return awardLoyaltyStamp(request.ctx, body);
  });

  app.post('/api/v1/pos/loyalty/redeem', { preHandler: [posGuard] }, async (request) => {
    const body = PosLoyaltyRedeemRequestSchema.parse(request.body);
    return redeemLoyaltyReward(request.ctx, body);
  });

  /* ---------- Admin Feedback Inbox Endpoints ---------- */

  app.get('/api/v1/admin/feedback', { preHandler: [adminGuard] }, async (request) => {
    const { status } = AdminFeedbackQuerySchema.parse(request.query);
    return listAdminFeedback(request.ctx, status);
  });

  app.patch('/api/v1/admin/feedback/:id', { preHandler: [adminGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const { status } = UpdateFeedbackStatusRequestSchema.parse(request.body);
    return updateAdminFeedbackStatus(request.ctx, id, status);
  });
}
