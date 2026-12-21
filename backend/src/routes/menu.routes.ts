import type { FastifyInstance } from 'fastify';
import { getPublicMenu } from '../services/menu.service.js';

export async function registerMenuRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/menu', async (request) => {
    return getPublicMenu(request.ctx);
  });
}
