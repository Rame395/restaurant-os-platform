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

export const ForgotPasswordRequestSchema = z.object({
  email: z.string().trim().email(),
});
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;

export const ForgotPasswordResponseSchema = z.object({
  ok: z.literal(true),
  message: z.string(),
  devResetUrl: z.string().url().optional(),
});
export type ForgotPasswordResponse = z.infer<typeof ForgotPasswordResponseSchema>;

export const ResetPasswordRequestSchema = z
  .object({
    token: z.string().trim().min(20).max(256),
    newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128).optional(),
    newPin: z
      .string()
      .trim()
      .regex(/^\d{4,8}$/, 'PIN must be 4 to 8 numeric digits')
      .optional(),
  })
  .refine((d) => Boolean(d.newPassword || d.newPin), {
    message: 'Provide a new password, a new PIN, or both',
  });
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

export const ResetPasswordResponseSchema = z.object({
  ok: z.literal(true),
  email: z.string().email(),
  updatedPassword: z.boolean(),
  updatedPin: z.boolean(),
});
export type ResetPasswordResponse = z.infer<typeof ResetPasswordResponseSchema>;
