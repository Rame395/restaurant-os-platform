import { z } from 'zod';

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  timestamp: z.string(),
  service: z.string(),
  tenant: z.object({
    slug: z.string(),
    name: z.string(),
    plan: z.string(),
  }),
  db: z.literal('connected'),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;
