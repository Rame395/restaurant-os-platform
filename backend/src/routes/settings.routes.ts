import type { FastifyInstance } from 'fastify';
import { getPublicSettings } from '../services/settings.service.js';

export async function registerSettingsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/settings/public', async (request) => {
    return getPublicSettings(request.ctx);
  });
}
