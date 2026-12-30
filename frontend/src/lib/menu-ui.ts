import type { Allergen } from '@shabankyo/shared';

/** Clean sentence-case labels for the 14 UK mandatory declarable allergens. */
export const ALLERGEN_LABELS: Record<Allergen, string> = {
  CELERY: 'Celery',
  GLUTEN: 'Gluten',
  CRUSTACEANS: 'Crustaceans',
  EGGS: 'Eggs',
  FISH: 'Fish',
  LUPIN: 'Lupin',
  MILK: 'Milk',
  MOLLUSCS: 'Molluscs',
  MUSTARD: 'Mustard',
  NUTS: 'Tree nuts',
  PEANUTS: 'Peanuts',
  SESAME: 'Sesame',
  SOYA: 'Soya',
  SULPHITES: 'Sulphites',
};

/** Common allergens surfaced as 1-tap tableside exclusion filters on the Waiter Pad. */
export const WAITER_ALLERGY_FILTERS: readonly Allergen[] = [
  'PEANUTS',
  'NUTS',
  'GLUTEN',
  'MILK',
  'EGGS',
  'CRUSTACEANS',
  'FISH',
  'SOYA',
  'SESAME',
];

export function formatAllergenLabel(allergen: Allergen): string {
  return ALLERGEN_LABELS[allergen] ?? allergen;
}

/** Extract 1-2 uppercase initials for clean fallback dish thumbnails when no photo exists. */
export function getDishInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => /[a-zA-Z0-9]/.test(w));
  if (words.length === 0) return '•';
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]!.charAt(0)}${words[1]!.charAt(0)}`.toUpperCase();
}
