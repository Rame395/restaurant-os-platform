import { z } from 'zod';

export const ApiKeyScopeSchema = z.enum([
  'pos:read',
  'pos:write',
  'orders:transition',
  'payments:write',
  'menu:read',
  'print:read',
  'reports:read',
]);
export type ApiKeyScope = z.infer<typeof ApiKeyScopeSchema>;

export const ALL_API_KEY_SCOPES: ApiKeyScope[] = [...ApiKeyScopeSchema.options];

export const API_KEY_SCOPE_META: Record<
  ApiKeyScope,
  { label: string; description: string }
> = {
  'pos:read': {
    label: 'Read Till & Orders',
    description: 'View active tickets, kitchen queue, held orders & receipts',
  },
  'pos:write': {
    label: 'Create & Edit Till Orders',
    description: 'Push new orders, modify open tickets & approve/reject QR orders',
  },
  'orders:transition': {
    label: 'Update Order Status',
    description: 'Move tickets across Preparing, Ready, Completed, or Void',
  },
  'payments:write': {
    label: 'Settle Payments & Shifts',
    description: 'Record card/cash settlements, refunds, shifts & ESC/POS receipts',
  },
  'menu:read': {
    label: 'Read Menu & 86 Stock',
    description: 'Sync full menu categories, modifiers, prices & availability',
  },
  'print:read': {
    label: 'Read & Ack Print Jobs',
    description: 'Pull KOT/BOT/receipt tickets & mark jobs printed',
  },
  'reports:read': {
    label: 'Read Sales & X/Z Reports',
    description: 'Read daily/weekly revenue summaries and CSV exports',
  },
};

export const API_KEY_PRESETS: Array<{
  id: 'EXTERNAL_TILL' | 'DELIVERY_AGGREGATOR' | 'PRINT_BRIDGE' | 'ACCOUNTING_SYNC';
  label: string;
  description: string;
  scopes: ApiKeyScope[];
}> = [
  {
    id: 'EXTERNAL_TILL',
    label: 'External Till / EPOS',
    description: 'Full counter till sync: menu, orders, status, payments & receipts',
    scopes: ['pos:read', 'pos:write', 'orders:transition', 'payments:write', 'menu:read', 'print:read'],
  },
  {
    id: 'DELIVERY_AGGREGATOR',
    label: 'Delivery App / Aggregator',
    description: 'Push incoming delivery orders, track status & sync menu items',
    scopes: ['menu:read', 'pos:read', 'pos:write', 'orders:transition'],
  },
  {
    id: 'PRINT_BRIDGE',
    label: 'Local Print / KOT Bridge',
    description: 'Pull pending kitchen tickets and receipts without order write access',
    scopes: ['print:read', 'pos:read'],
  },
  {
    id: 'ACCOUNTING_SYNC',
    label: 'Accounting & Sales Sync',
    description: 'Read-only daily sales totals and VAT CSV exports',
    scopes: ['reports:read'],
  },
];

export const ApiKeyViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  keyPrefix: z.string(),
  scopes: z.array(ApiKeyScopeSchema),
  active: z.boolean(),
  expiresAt: z.string().nullable(),
  lastUsedAt: z.string().nullable(),
  lastUsedIp: z.string().nullable(),
  createdByName: z.string().nullable(),
  createdAt: z.string(),
});
export type ApiKeyView = z.infer<typeof ApiKeyViewSchema>;

export const CreateApiKeyRequestSchema = z.object({
  name: z.string().trim().min(2, 'Key name is required').max(80),
  scopes: z.array(ApiKeyScopeSchema).min(1, 'Select at least one permission scope').max(7),
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
});
export type CreateApiKeyRequest = z.infer<typeof CreateApiKeyRequestSchema>;

export const CreateApiKeyResponseSchema = z.object({
  apiKey: ApiKeyViewSchema,
  rawKey: z.string(),
});
export type CreateApiKeyResponse = z.infer<typeof CreateApiKeyResponseSchema>;

export const ApiKeyListResponseSchema = z.object({
  keys: z.array(ApiKeyViewSchema),
});
export type ApiKeyListResponse = z.infer<typeof ApiKeyListResponseSchema>;

export const ApiKeyWhoamiResponseSchema = z.object({
  authenticated: z.literal(true),
  keyId: z.string(),
  name: z.string(),
  keyPrefix: z.string(),
  tenantSlug: z.string(),
  tenantName: z.string(),
  scopes: z.array(ApiKeyScopeSchema),
  expiresAt: z.string().nullable(),
});
export type ApiKeyWhoamiResponse = z.infer<typeof ApiKeyWhoamiResponseSchema>;
