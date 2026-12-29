import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AdminCombinableGroupInputSchema,
  AdminFloorInputSchema,
  AdminFloorLayoutSaveSchema,
  AdminFloorUpdateSchema,
  AdminMenuCategoryInputSchema,
  AdminMenuItemInputSchema,
  AdminModifierGroupInputSchema,
  AdminOfferInputSchema,
  AdminPromoInputSchema,
  AdminTableInputSchema,
  AdminZoneInputSchema,
  CreateSpecialDayRequestSchema,
  CreateStaffRequestSchema,
  MediaFolderSchema,
  ReportPeriodSchema,
  SaveFloor360CalibrationSchema,
  ToggleMenuAvailabilityRequestSchema,
  UpdateAdminSettingsRequestSchema,
  UpdateOpeningHoursRequestSchema,
  UpdateStaffRequestSchema,
} from '@shabankyo/shared';
import { requireRole } from '../middleware/auth.js';
import { ValidationError } from '../lib/errors.js';
import {
  getMediaStorageStatus,
  uploadTenantMedia,
} from '../services/media.service.js';
import {
  createCombinableGroup,
  createDiningTable,
  createFloor,
  createFloorZone,
  createMenuCategory,
  createMenuItem,
  createModifierGroup,
  createOffer,
  createPromo,
  createSpecialDay,
  createStaffMember,
  deleteCombinableGroup,
  deleteCustomerDataByEmail,
  deleteDiningTable,
  deleteFloor,
  deleteMenuCategory,
  deleteMenuItem,
  deleteModifierGroup,
  deleteOffer,
  deletePromo,
  deleteSpecialDay,
  exportCustomerDataByEmail,
  getAdminHours,
  getAdminSettings,
  getTableQrLink,
  listAdminMenu,
  listAdminOffers,
  listAdminPromos,
  listAdminStaff,
  listAdminTables,
  revokeStaffSessions,
  saveFloor360Calibration,
  saveFloorLayout,
  toggleMenuItemAvailability,
  updateAdminSettings,
  updateDiningTable,
  updateFloor,
  updateMenuItem,
  updateOffer,
  updateOpeningHours,
  updatePromo,
  updateStaffMember,
} from '../services/admin.service.js';
import {
  exportReportCsv,
  getAdminReport,
  listAuditLogs,
} from '../services/reports.service.js';

const IdParamSchema = z.object({ id: z.string().min(1) });
const ReportQuerySchema = z.object({
  period: ReportPeriodSchema.default('daily'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
const AuditQuerySchema = z.object({
  action: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
const GdprEmailSchema = z.object({
  email: z.string().trim().email(),
});
const MediaUploadQuerySchema = z.object({
  folder: MediaFolderSchema.default('dishes'),
});

export async function registerAdminRoutes(app: FastifyInstance): Promise<void> {
  const adminGuard = requireRole('OWNER', 'MANAGER');

  /* Menu */
  app.get('/api/v1/admin/menu', { preHandler: [adminGuard] }, async (request) => {
    return listAdminMenu(request.ctx);
  });
  app.post('/api/v1/admin/menu/items', { preHandler: [adminGuard] }, async (request, reply) => {
    const body = AdminMenuItemInputSchema.parse(request.body);
    const created = await createMenuItem(request.ctx, body);
    return reply.status(201).send(created);
  });
  app.put('/api/v1/admin/menu/items/:id', { preHandler: [adminGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const body = AdminMenuItemInputSchema.parse(request.body);
    return updateMenuItem(request.ctx, id, body);
  });
  app.patch(
    '/api/v1/admin/menu/items/:id/availability',
    { preHandler: [adminGuard] },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const { isAvailable } = ToggleMenuAvailabilityRequestSchema.parse(request.body);
      return toggleMenuItemAvailability(request.ctx, id, isAvailable);
    },
  );
  app.delete('/api/v1/admin/menu/items/:id', { preHandler: [adminGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    await deleteMenuItem(request.ctx, id);
    return { ok: true };
  });
  app.post('/api/v1/admin/menu/categories', { preHandler: [adminGuard] }, async (request, reply) => {
    const body = AdminMenuCategoryInputSchema.parse(request.body);
    const created = await createMenuCategory(request.ctx, body);
    return reply.status(201).send(created);
  });
  app.delete(
    '/api/v1/admin/menu/categories/:id',
    { preHandler: [adminGuard] },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      await deleteMenuCategory(request.ctx, id);
      return { ok: true };
    },
  );
  app.post(
    '/api/v1/admin/menu/modifier-groups',
    { preHandler: [adminGuard] },
    async (request, reply) => {
      const body = AdminModifierGroupInputSchema.parse(request.body);
      const created = await createModifierGroup(request.ctx, body);
      return reply.status(201).send(created);
    },
  );
  app.delete(
    '/api/v1/admin/menu/modifier-groups/:id',
    { preHandler: [adminGuard] },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      await deleteModifierGroup(request.ctx, id);
      return { ok: true };
    },
  );

  /* Floors, Tables & Zones */
  app.get('/api/v1/admin/tables', { preHandler: [adminGuard] }, async (request) => {
    return listAdminTables(request.ctx);
  });
  app.post(
    '/api/v1/admin/floors',
    { preHandler: [adminGuard], bodyLimit: 3 * 1024 * 1024 },
    async (request, reply) => {
      const body = AdminFloorInputSchema.parse(request.body);
      const created = await createFloor(request.ctx, body);
      return reply.status(201).send(created);
    },
  );
  app.put(
    '/api/v1/admin/floors/:id',
    { preHandler: [adminGuard], bodyLimit: 3 * 1024 * 1024 },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = AdminFloorUpdateSchema.parse(request.body);
      return updateFloor(request.ctx, id, body);
    },
  );
  app.delete('/api/v1/admin/floors/:id', { preHandler: [adminGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    await deleteFloor(request.ctx, id);
    return { ok: true };
  });
  app.put(
    '/api/v1/admin/floors/:id/layout',
    { preHandler: [adminGuard], bodyLimit: 3 * 1024 * 1024 },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = AdminFloorLayoutSaveSchema.parse(request.body);
      return saveFloorLayout(request.ctx, id, body);
    },
  );
  app.put(
    '/api/v1/admin/floors/:id/360',
    { preHandler: [adminGuard], bodyLimit: 3 * 1024 * 1024 },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = SaveFloor360CalibrationSchema.parse(request.body);
      return saveFloor360Calibration(request.ctx, id, body);
    },
  );
  app.post('/api/v1/admin/zones', { preHandler: [adminGuard] }, async (request, reply) => {
    const body = AdminZoneInputSchema.parse(request.body);
    const created = await createFloorZone(request.ctx, body);
    return reply.status(201).send(created);
  });
  app.post('/api/v1/admin/tables', { preHandler: [adminGuard] }, async (request, reply) => {
    const body = AdminTableInputSchema.parse(request.body);
    const created = await createDiningTable(request.ctx, body);
    return reply.status(201).send(created);
  });
  app.put('/api/v1/admin/tables/:id', { preHandler: [adminGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const body = AdminTableInputSchema.parse(request.body);
    return updateDiningTable(request.ctx, id, body);
  });
  app.delete('/api/v1/admin/tables/:id', { preHandler: [adminGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    await deleteDiningTable(request.ctx, id);
    return { ok: true };
  });
  app.get('/api/v1/admin/tables/:id/qr-link', { preHandler: [adminGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    return getTableQrLink(request.ctx, id);
  });
  app.post(
    '/api/v1/admin/tables/combinations',
    { preHandler: [adminGuard] },
    async (request, reply) => {
      const body = AdminCombinableGroupInputSchema.parse(request.body);
      const created = await createCombinableGroup(request.ctx, body);
      return reply.status(201).send(created);
    },
  );
  app.delete(
    '/api/v1/admin/tables/combinations/:id',
    { preHandler: [adminGuard] },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      await deleteCombinableGroup(request.ctx, id);
      return { ok: true };
    },
  );

  /* Opening Hours & Special Days */
  app.get('/api/v1/admin/hours', { preHandler: [adminGuard] }, async (request) => {
    return getAdminHours(request.ctx);
  });
  app.put('/api/v1/admin/hours', { preHandler: [adminGuard] }, async (request) => {
    const body = UpdateOpeningHoursRequestSchema.parse(request.body);
    return updateOpeningHours(request.ctx, body);
  });
  app.post('/api/v1/admin/special-days', { preHandler: [adminGuard] }, async (request, reply) => {
    const body = CreateSpecialDayRequestSchema.parse(request.body);
    await createSpecialDay(request.ctx, body);
    return reply.status(201).send({ ok: true });
  });
  app.delete('/api/v1/admin/special-days/:id', { preHandler: [adminGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    await deleteSpecialDay(request.ctx, id);
    return { ok: true };
  });

  /* Promos & Offers */
  app.get('/api/v1/admin/promos', { preHandler: [adminGuard] }, async (request) => {
    return listAdminPromos(request.ctx);
  });
  app.post('/api/v1/admin/promos', { preHandler: [adminGuard] }, async (request, reply) => {
    const body = AdminPromoInputSchema.parse(request.body);
    const created = await createPromo(request.ctx, body);
    return reply.status(201).send(created);
  });
  app.put('/api/v1/admin/promos/:id', { preHandler: [adminGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const body = AdminPromoInputSchema.parse(request.body);
    return updatePromo(request.ctx, id, body);
  });
  app.delete('/api/v1/admin/promos/:id', { preHandler: [adminGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    await deletePromo(request.ctx, id);
    return { ok: true };
  });

  app.get('/api/v1/admin/offers', { preHandler: [adminGuard] }, async (request) => {
    return listAdminOffers(request.ctx);
  });
  app.post('/api/v1/admin/offers', { preHandler: [adminGuard] }, async (request, reply) => {
    const body = AdminOfferInputSchema.parse(request.body);
    const created = await createOffer(request.ctx, body);
    return reply.status(201).send(created);
  });
  app.put('/api/v1/admin/offers/:id', { preHandler: [adminGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const body = AdminOfferInputSchema.parse(request.body);
    return updateOffer(request.ctx, id, body);
  });
  app.delete('/api/v1/admin/offers/:id', { preHandler: [adminGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    await deleteOffer(request.ctx, id);
    return { ok: true };
  });

  /* Staff */
  app.get('/api/v1/admin/staff', { preHandler: [adminGuard] }, async (request) => {
    return listAdminStaff(request.ctx);
  });
  app.post('/api/v1/admin/staff', { preHandler: [adminGuard] }, async (request, reply) => {
    const body = CreateStaffRequestSchema.parse(request.body);
    const created = await createStaffMember(request.ctx, body);
    return reply.status(201).send(created);
  });
  app.put('/api/v1/admin/staff/:id', { preHandler: [adminGuard] }, async (request) => {
    const { id } = IdParamSchema.parse(request.params);
    const body = UpdateStaffRequestSchema.parse(request.body);
    return updateStaffMember(request.ctx, id, body);
  });
  app.post(
    '/api/v1/admin/staff/:id/revoke-sessions',
    { preHandler: [adminGuard] },
    async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      await revokeStaffSessions(request.ctx, id);
      return { ok: true };
    },
  );

  /* Settings */
  app.get('/api/v1/admin/settings', { preHandler: [adminGuard] }, async (request) => {
    return getAdminSettings(request.ctx);
  });
  app.put('/api/v1/admin/settings', { preHandler: [adminGuard] }, async (request) => {
    const body = UpdateAdminSettingsRequestSchema.parse(request.body);
    return updateAdminSettings(request.ctx, body);
  });

  /* Reports & Audit Log */
  app.get('/api/v1/admin/reports', { preHandler: [adminGuard] }, async (request) => {
    const query = ReportQuerySchema.parse(request.query);
    return getAdminReport(request.ctx, query);
  });
  app.get('/api/v1/admin/reports/csv', { preHandler: [adminGuard] }, async (request, reply) => {
    const query = ReportQuerySchema.parse(request.query);
    const { filename, csv } = await exportReportCsv(request.ctx, query);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .send(csv);
  });
  app.get('/api/v1/admin/audit-logs', { preHandler: [adminGuard] }, async (request) => {
    const query = AuditQuerySchema.parse(request.query);
    return listAuditLogs(request.ctx, query);
  });

  /* Media Uploads (S3-compatible Backblaze B2 / Cloudflare R2 / AWS S3) */
  app.get('/api/v1/admin/media/status', { preHandler: [adminGuard] }, async () => {
    return getMediaStorageStatus();
  });
  app.post(
    '/api/v1/admin/media/upload',
    {
      preHandler: [adminGuard],
      config: {
        rateLimit: {
          max: 30,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const { folder } = MediaUploadQuerySchema.parse(request.query);
      const file = await request.file();
      if (!file) {
        throw new ValidationError('No image file provided in multipart field');
      }
      const buffer = await file.toBuffer();
      const hostHeader = Array.isArray(request.headers.host)
        ? request.headers.host[0]
        : request.headers.host;
      const protoHeader = request.headers['x-forwarded-proto'];
      const proto =
        (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader)?.split(',')[0]?.trim() ||
        request.protocol ||
        'http';
      const publicOrigin = hostHeader ? `${proto}://${hostHeader}` : 'http://localhost:4000';
      const uploaded = await uploadTenantMedia(request.ctx, {
        folder,
        buffer,
        originalFilename: file.filename,
        publicOrigin,
      });
      return reply.status(201).send(uploaded);
    },
  );

  /* UK GDPR */
  app.get('/api/v1/admin/gdpr/export', { preHandler: [adminGuard] }, async (request) => {
    const { email } = GdprEmailSchema.parse(request.query);
    return exportCustomerDataByEmail(request.ctx, email);
  });
  app.post('/api/v1/admin/gdpr/delete', { preHandler: [adminGuard] }, async (request) => {
    const { email } = GdprEmailSchema.parse(request.body);
    await deleteCustomerDataByEmail(request.ctx, email);
    return { ok: true };
  });
}
