import type { FastifyRequest } from 'fastify';
import type { RequestContext } from '../tenant/context.js';

declare module 'fastify' {
  interface FastifyRequest {
    ctx: RequestContext;
  }
}

export type {};
