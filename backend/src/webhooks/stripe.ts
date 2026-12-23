import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { loadEnv } from '../config/env.js';
import { ForbiddenError, UnauthorizedError, ValidationError } from '../lib/errors.js';
import { settleOrderPayment } from '../services/payment.service.js';

export function verifyStripeSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  secret: string,
  options: { nowSec?: number; toleranceSec?: number } = {},
): boolean {
  if (!signatureHeader) return false;
  const parts = signatureHeader.split(',').map((p) => p.trim());
  const timestampPart = parts.find((p) => p.startsWith('t='));
  const signatures = parts.filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  if (!timestampPart || signatures.length === 0) return false;

  const timestampStr = timestampPart.slice(2);
  const timestampNum = Number(timestampStr);
  if (!Number.isFinite(timestampNum) || timestampNum <= 0) {
    return false;
  }

  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  const toleranceSec = options.toleranceSec ?? 300;
  if (nowSec - timestampNum > toleranceSec || timestampNum - nowSec > 60) {
    return false;
  }

  const payload = `${timestampStr}.${Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody}`;
  const expected = createHmac('sha256', secret).update(payload, 'utf8').digest('hex');

  const expectedBuf = Buffer.from(expected, 'hex');
  return signatures.some((sig) => {
    try {
      const actualBuf = Buffer.from(sig, 'hex');
      return actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf);
    } catch {
      return false;
    }
  });
}

interface StripeEventPayload {
  id?: string;
  type?: string;
  data?: {
    object?: {
      id?: string;
      metadata?: {
        orderId?: string;
      };
    };
  };
}

export async function registerStripeWebhookRoutes(app: FastifyInstance): Promise<void> {
  await app.register(async (scoped) => {
    scoped.addContentTypeParser(
      'application/json',
      { parseAs: 'buffer' },
      (_req, body, done) => {
        done(null, body);
      },
    );

    scoped.post('/api/v1/webhooks/stripe', async (request) => {
      const flags = await request.ctx.db.featureFlags.findUnique({ where: { id: 'default' } });
      if (!flags?.stripe) {
        throw new ForbiddenError('Stripe webhook is disabled for this tenant');
      }

      const env = loadEnv();
      if (!env.STRIPE_WEBHOOK_SECRET) {
        throw new ValidationError('STRIPE_WEBHOOK_SECRET is not configured');
      }

      const rawBody = Buffer.isBuffer(request.body)
        ? request.body
        : Buffer.from(JSON.stringify(request.body ?? {}));

      const sigHeader = request.headers['stripe-signature'];
      const signature = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;

      if (!verifyStripeSignature(rawBody, signature, env.STRIPE_WEBHOOK_SECRET)) {
        throw new UnauthorizedError('Invalid Stripe webhook signature');
      }

      const event = JSON.parse(rawBody.toString('utf8')) as StripeEventPayload;
      if (
        (event.type === 'payment_intent.succeeded' ||
          event.type === 'checkout.session.completed') &&
        event.id &&
        event.data?.object?.metadata?.orderId
      ) {
        const orderId = event.data.object.metadata.orderId;
        const providerRef = event.data.object.id ?? event.id;
        await settleOrderPayment(request.ctx, orderId, {
          method: 'STRIPE',
          providerRef,
          idempotencyKey: `stripe_evt_${event.id}`,
        });
      }

      return { received: true };
    });
  });
}
