import { z } from 'zod';
import { StaffPermissionSchema, StaffRoleSchema } from '../enums.js';

export const EmailLoginRequestSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(4).max(128),
});
export type EmailLoginRequest = z.infer<typeof EmailLoginRequestSchema>;

export const PinLoginRequestSchema = z.object({
  staffId: z.string().min(1).optional(),
  pin: z.string().trim().regex(/^\d{4,8}$/, 'PIN must be 4 to 8 digits'),
});
export type PinLoginRequest = z.infer<typeof PinLoginRequestSchema>;

export const StaffMemberPublicSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: StaffRoleSchema,
});
export type StaffMemberPublic = z.infer<typeof StaffMemberPublicSchema>;

export const AuthUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().email(),
  role: StaffRoleSchema,
  permissions: z.array(StaffPermissionSchema).default([]),
  tenantId: z.string(),
  tenantSlug: z.string(),
  tenantName: z.string(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const AuthResponseSchema = z.object({
  user: AuthUserSchema,
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const AuthSessionResponseSchema = z.object({
  authenticated: z.boolean(),
  user: AuthUserSchema.nullable(),
});
export type AuthSessionResponse = z.infer<typeof AuthSessionResponseSchema>;

export const StaffListResponseSchema = z.object({
  staff: z.array(StaffMemberPublicSchema),
});
export type StaffListResponse = z.infer<typeof StaffListResponseSchema>;
