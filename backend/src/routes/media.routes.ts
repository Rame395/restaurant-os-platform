import type { FastifyInstance } from 'fastify';
import { getTenantMediaObject } from '../services/media.service.js';

export async function registerMediaRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/media/*', async (request, reply) => {
    const rawKey = (request.params as { '*': string })['*'] || '';
    const key = rawKey.replace(/^\/+/, '');
    const obj = await getTenantMediaObject(key);

    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    reply.header('Cross-Origin-Resource-Policy', 'cross-origin');
    reply.header('Access-Control-Allow-Origin', '*');
    reply.header('X-Content-Type-Options', 'nosniff');

    if (obj.etag) {
      reply.header('ETag', obj.etag);
      const inm = request.headers['if-none-match'];
      if (inm === obj.etag) {
        return reply.status(304).send();
      }
    }

    reply.header('Content-Type', obj.contentType);
    return reply.send(obj.buffer);
  });
}
