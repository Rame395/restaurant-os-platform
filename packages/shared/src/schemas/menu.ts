import { z } from 'zod';
import { AllergenSchema, PrepStationSchema } from '../enums.js';

export const TranslationsMapSchema = z.record(z.string(), z.string());

export const ModifierOptionSchema = z.object({
  id: z.string(),
  key: z.string(),
  label: z.string(),
  priceMinor: z.number().int(),
  isDefault: z.boolean(),
  sortOrder: z.number().int(),
  translations: TranslationsMapSchema,
});
export type ModifierOption = z.infer<typeof ModifierOptionSchema>;

export const ModifierGroupSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  required: z.boolean(),
  multiSelect: z.boolean(),
  sortOrder: z.number().int(),
  translations: TranslationsMapSchema,
  options: z.array(ModifierOptionSchema),
});
export type ModifierGroup = z.infer<typeof ModifierGroupSchema>;

export const MenuItemPublicSchema = z.object({
  id: z.string(),
  slug: z.string(),
  categoryKey: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  priceMinor: z.number().int().nullable(),
  originalPriceMinor: z.number().int().nullable().optional(),
  offerBadge: z.string().nullable().optional(),
  subgroup: z.string().nullable(),
  isAvailable: z.boolean(),
  isSpecial: z.boolean(),
  stockRemaining: z.number().int().nonnegative().nullable().optional(),
  imageUrl: z.string().nullable(),
  prepStation: PrepStationSchema,
  allergens: z.array(AllergenSchema),
  translations: TranslationsMapSchema,
  modifierGroups: z.array(ModifierGroupSchema),
});
export type MenuItemPublic = z.infer<typeof MenuItemPublicSchema>;

export const MenuCategoryPublicSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  noteKey: z.string().nullable(),
  sortOrder: z.number().int(),
  translations: TranslationsMapSchema,
  items: z.array(MenuItemPublicSchema),
});
export type MenuCategoryPublic = z.infer<typeof MenuCategoryPublicSchema>;

export const PublicTableSchema = z.object({
  id: z.string(),
  tableNumber: z.number().int(),
  seats: z.number().int(),
  zoneKey: z.string(),
  zoneName: z.string(),
});
export type PublicTable = z.infer<typeof PublicTableSchema>;

export const PublicMenuResponseSchema = z.object({
  categories: z.array(MenuCategoryPublicSchema),
  stats: z.object({
    dishCount: z.number().int(),
    tableCount: z.number().int(),
    availableTablesTonight: z.number().int(),
  }),
  tables: z.array(PublicTableSchema),
});
export type PublicMenuResponse = z.infer<typeof PublicMenuResponseSchema>;
