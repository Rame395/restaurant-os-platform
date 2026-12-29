import { z } from 'zod';

export const ServiceCallReasonSchema = z.enum([
  'BILL',
  'WAITER',
  'WATER',
  'CUTLERY',
  'ALLERGY_QUESTION',
]);
export type ServiceCallReason = z.infer<typeof ServiceCallReasonSchema>;

export const ServiceCallStatusSchema = z.enum(['OPEN', 'ACKNOWLEDGED', 'RESOLVED']);
export type ServiceCallStatus = z.infer<typeof ServiceCallStatusSchema>;

export const SERVICE_CALL_REASON_META: Record<
  ServiceCallReason,
  { label: string; shortTag: string; description: string }
> = {
  BILL: {
    label: 'Ask for Bill',
    shortTag: 'BILL',
    description: 'Bring the bill or card machine to our table',
  },
  WAITER: {
    label: 'Call Waiter',
    shortTag: 'BELL',
    description: 'General assistance or ready to order',
  },
  WATER: {
    label: 'Water / Refill',
    shortTag: 'WATER',
    description: 'Tap water, ice, or drink top-up',
  },
  CUTLERY: {
    label: 'Cutlery / Napkins',
    shortTag: 'CUTLERY',
    description: 'Chopsticks, forks, napkins, or condiments',
  },
  ALLERGY_QUESTION: {
    label: 'Allergy / Question',
    shortTag: 'ALLERGY',
    description: 'Ask staff about ingredients or dietary needs',
  },
};

export const CreateServiceCallRequestSchema = z.object({
  tableNumber: z.number().int().min(1).max(999),
  qrSig: z.string().trim().min(16).max(64).optional(),
  reason: ServiceCallReasonSchema,
  note: z.string().trim().max(160).optional(),
});
export type CreateServiceCallRequest = z.infer<typeof CreateServiceCallRequestSchema>;

export const ServiceCallViewSchema = z.object({
  id: z.string(),
  tableNumber: z.number().int(),
  reason: ServiceCallReasonSchema,
  note: z.string().nullable(),
  status: ServiceCallStatusSchema,
  acknowledgedByName: z.string().nullable(),
  createdAt: z.string().datetime(),
  acknowledgedAt: z.string().datetime().nullable(),
  resolvedAt: z.string().datetime().nullable(),
});
export type ServiceCallView = z.infer<typeof ServiceCallViewSchema>;

export const CreateServiceCallResponseSchema = z.object({
  call: ServiceCallViewSchema,
  deduplicated: z.boolean(),
});
export type CreateServiceCallResponse = z.infer<typeof CreateServiceCallResponseSchema>;

export const ActiveServiceCallsResponseSchema = z.object({
  calls: z.array(ServiceCallViewSchema),
});
export type ActiveServiceCallsResponse = z.infer<typeof ActiveServiceCallsResponseSchema>;
