import { z } from 'zod';
import { GuestHubConfigSchema, PublicSettingsResponseSchema } from './settings.js';

export const FeedbackCategorySchema = z.enum(['FOOD', 'SERVICE', 'AMBIENCE', 'IDEA', 'OTHER']);
export type FeedbackCategory = z.infer<typeof FeedbackCategorySchema>;

export const FeedbackStatusSchema = z.enum(['NEW', 'REVIEWED', 'RESOLVED']);
export type FeedbackStatus = z.infer<typeof FeedbackStatusSchema>;

export const LoyaltyEventTypeSchema = z.enum(['ENROLL', 'EARN_STAMP', 'REDEEM_REWARD', 'ADJUST']);
export type LoyaltyEventType = z.infer<typeof LoyaltyEventTypeSchema>;

export const HubMemberPassSchema = z.object({
  memberCode: z.string(),
  firstName: z.string(),
  stamps: z.number().int().nonnegative(),
  lifetimeStamps: z.number().int().nonnegative(),
  stampsTarget: z.number().int().min(2).max(20),
  rewardTitle: z.string(),
  rewardDiscountMinor: z.number().int().nonnegative(),
  rewardReady: z.boolean(),
  rewardsEarned: z.number().int().nonnegative(),
  rewardsRedeemed: z.number().int().nonnegative(),
});
export type HubMemberPass = z.infer<typeof HubMemberPassSchema>;

export const PublicHubResponseSchema = z.object({
  enabled: z.boolean(),
  settings: PublicSettingsResponseSchema,
  config: GuestHubConfigSchema,
  wifiConfigured: z.boolean(),
  activeOffersCount: z.number().int().nonnegative(),
});
export type PublicHubResponse = z.infer<typeof PublicHubResponseSchema>;

export const HubEnrollRequestSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(160),
  birthdayMonth: z.number().int().min(1).max(12).nullable().optional(),
  birthdayDay: z.number().int().min(1).max(31).nullable().optional(),
  marketingConsent: z.boolean().default(false),
});
export type HubEnrollRequest = z.infer<typeof HubEnrollRequestSchema>;

export const HubFeedbackRequestSchema = z.object({
  rating: z.number().int().min(1).max(5).nullable().optional(),
  category: FeedbackCategorySchema.default('IDEA'),
  message: z.string().trim().min(3).max(1200),
  guestName: z.string().trim().max(100).nullable().optional(),
  guestEmail: z.string().trim().email().max(160).nullable().optional(),
  tableNumber: z.number().int().min(1).max(999).nullable().optional(),
});
export type HubFeedbackRequest = z.infer<typeof HubFeedbackRequestSchema>;

export const HubFeedbackResponseSchema = z.object({
  id: z.string(),
  showGoogleReview: z.boolean(),
  googleReviewUrl: z.string().nullable(),
});
export type HubFeedbackResponse = z.infer<typeof HubFeedbackResponseSchema>;

export const PosLoyaltyMemberSchema = z.object({
  id: z.string(),
  name: z.string(),
  emailMasked: z.string(),
  memberCode: z.string(),
  stamps: z.number().int().nonnegative(),
  lifetimeStamps: z.number().int().nonnegative(),
  stampsTarget: z.number().int().min(2).max(20),
  rewardTitle: z.string(),
  rewardDiscountMinor: z.number().int().nonnegative(),
  rewardReady: z.boolean(),
  rewardsEarned: z.number().int().nonnegative(),
  rewardsRedeemed: z.number().int().nonnegative(),
});
export type PosLoyaltyMember = z.infer<typeof PosLoyaltyMemberSchema>;

export const PosLoyaltyLookupResponseSchema = z.object({
  members: z.array(PosLoyaltyMemberSchema),
});
export type PosLoyaltyLookupResponse = z.infer<typeof PosLoyaltyLookupResponseSchema>;

export const PosLoyaltyStampRequestSchema = z.object({
  customerId: z.string().min(1),
  count: z.number().int().min(1).max(5).default(1),
  orderId: z.string().min(1).optional(),
  note: z.string().trim().max(160).optional(),
});
export type PosLoyaltyStampRequest = z.infer<typeof PosLoyaltyStampRequestSchema>;

export const PosLoyaltyRedeemRequestSchema = z.object({
  customerId: z.string().min(1),
  orderId: z.string().min(1).optional(),
  note: z.string().trim().max(160).optional(),
});
export type PosLoyaltyRedeemRequest = z.infer<typeof PosLoyaltyRedeemRequestSchema>;

export const PosLoyaltyRedeemResponseSchema = z.object({
  member: PosLoyaltyMemberSchema,
  rewardTitle: z.string(),
  rewardDiscountMinor: z.number().int().nonnegative(),
});
export type PosLoyaltyRedeemResponse = z.infer<typeof PosLoyaltyRedeemResponseSchema>;

export const AdminFeedbackItemSchema = z.object({
  id: z.string(),
  rating: z.number().int().nullable(),
  category: FeedbackCategorySchema,
  message: z.string(),
  guestName: z.string().nullable(),
  guestEmail: z.string().nullable(),
  tableNumber: z.number().int().nullable(),
  status: FeedbackStatusSchema,
  createdAt: z.string(),
});
export type AdminFeedbackItem = z.infer<typeof AdminFeedbackItemSchema>;

export const AdminFeedbackListResponseSchema = z.object({
  items: z.array(AdminFeedbackItemSchema),
  unreadCount: z.number().int().nonnegative(),
});
export type AdminFeedbackListResponse = z.infer<typeof AdminFeedbackListResponseSchema>;

export const UpdateFeedbackStatusRequestSchema = z.object({
  status: FeedbackStatusSchema,
});
export type UpdateFeedbackStatusRequest = z.infer<typeof UpdateFeedbackStatusRequestSchema>;
