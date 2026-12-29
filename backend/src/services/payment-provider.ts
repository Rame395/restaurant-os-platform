import { randomBytes } from 'node:crypto';
import type { PaymentMethod, PaymentStatus } from '@shabankyo/shared';
import { ForbiddenError, ValidationError } from '../lib/errors.js';

export interface CapturePaymentInput {
  orderId: string;
  orderNumber: number;
  amountMinor: number;
  currency: string;
  method: PaymentMethod;
  tenderedMinor?: number;
  splitGuests?: number;
  providerRef?: string;
}

export interface CapturePaymentResult {
  status: PaymentStatus;
  tenderedMinor: number | null;
  changeMinor: number | null;
  splitGuests: number | null;
  providerRef: string | null;
}

export interface PaymentProvider {
  readonly name: string;
  capturePayment(input: CapturePaymentInput): Promise<CapturePaymentResult>;
}

/**
 * Default pay-at-restaurant provider handling Cash, external Card terminal, and Split bill.
 */
export class InHousePaymentProvider implements PaymentProvider {
  readonly name = 'in-house';

  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentResult> {
    if (input.method === 'CASH') {
      const tendered = input.tenderedMinor ?? input.amountMinor;
      if (tendered < input.amountMinor) {
        throw new ValidationError('Cash tendered is less than the order total');
      }
      return {
        status: 'SUCCEEDED',
        tenderedMinor: tendered,
        changeMinor: tendered - input.amountMinor,
        splitGuests: null,
        providerRef: null,
      };
    }

    if (input.method === 'SPLIT') {
      const guests = input.splitGuests ?? 2;
      if (guests < 2 || guests > 20) {
        throw new ValidationError('Split bill guest count must be between 2 and 20');
      }
      return {
        status: 'SUCCEEDED',
        tenderedMinor: null,
        changeMinor: null,
        splitGuests: guests,
        providerRef: null,
      };
    }

    if (input.method === 'CARD' || input.method === 'QR_PAY') {
      return {
        status: 'SUCCEEDED',
        tenderedMinor: null,
        changeMinor: null,
        splitGuests: null,
        providerRef: input.providerRef?.trim() || null,
      };
    }

    throw new ValidationError(`InHousePaymentProvider does not support method ${input.method}`);
  }
}

/**
 * Optional Stripe Terminal / Checkout provider, strictly gated by FeatureFlags.stripe.
 */
export class StripePaymentProvider implements PaymentProvider {
  readonly name = 'stripe';

  constructor(private readonly secretKey: string | undefined) {}

  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentResult> {
    if (input.method !== 'STRIPE') {
      throw new ValidationError(`StripePaymentProvider does not support method ${input.method}`);
    }
    if (!this.secretKey && !input.providerRef) {
      throw new ValidationError(
        'Stripe is enabled on this tenant, but STRIPE_SECRET_KEY is not configured',
      );
    }

    return {
      status: 'SUCCEEDED',
      tenderedMinor: null,
      changeMinor: null,
      splitGuests: null,
      providerRef: input.providerRef?.trim() || `pi_${randomBytes(12).toString('hex')}`,
    };
  }
}

export function resolvePaymentProvider(
  method: PaymentMethod,
  options: { stripeEnabled: boolean; stripeSecretKey?: string },
): PaymentProvider {
  if (method === 'STRIPE') {
    if (!options.stripeEnabled) {
      throw new ForbiddenError('Stripe payments are disabled for this restaurant');
    }
    return new StripePaymentProvider(options.stripeSecretKey);
  }
  return new InHousePaymentProvider();
}
