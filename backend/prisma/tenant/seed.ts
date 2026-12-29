import type { Allergen, OfferType, PrepStation, PrismaClient as TenantPrismaClient, StaffRole } from '../../src/generated/tenant-client/index.js';
import { assertSafeToSeed } from '../../src/lib/safety.js';
import { hashSecret } from '../../src/services/auth.service.js';
import {
  DEFAULT_DEV_DISPLAY_TOKEN,
  hashDeviceToken,
} from '../../src/services/display.service.js';

export interface SeedTenantOptions {
  name?: string;
  tagline?: string;
  minimal?: boolean;
  force?: boolean;
  databaseUrl?: string;
  skipDemoStaff?: boolean;
  ownerCredentials?: {
    name: string;
    email: string;
    password: string;
    pin: string;
  };
}

const DEFAULT_THEME_TOKENS = {
  canvas: '#F9F6F0',
  linen: '#F1ECE1',
  white: '#FFFFFF',
  crimson: '#9E1B1B',
  crimsonDark: '#7F1515',
  ink: '#1A1918',
  stone: '#66615A',
  line: '#DDD6C9',
  ok: '#2E6F40',
  reserved: '#B4690E',
  occupied: '#9E1B1B',
  ready: '#1D4ED8',
};

const CATEGORIES: Array<{
  key: string;
  name: string;
  noteKey: string | null;
  translations: Record<string, string>;
}> = [
  { key: 'wait', name: 'While You Wait', noteKey: null, translations: { en: 'While You Wait', ja: 'お待ちの間に', zh: '餐前小食', th: 'ทานเล่นระหว่างรอ' } },
  { key: 'starters', name: 'Starters', noteKey: null, translations: { en: 'Starters', ja: '前菜', zh: '前菜', th: 'อาหารเรียกน้ำย่อย' } },
  { key: 'shanghai', name: 'From Shanghai', noteKey: 'note_base', translations: { en: 'From Shanghai', ja: '上海から', zh: '来自上海', th: 'จากเซี่ยงไฮ้' } },
  { key: 'bangkok', name: 'From Bangkok', noteKey: 'note_base', translations: { en: 'From Bangkok', ja: 'バンコクから', zh: '来自曼谷', th: 'จากกรุงเทพฯ' } },
  { key: 'tokyo', name: 'From Tokyo', noteKey: null, translations: { en: 'From Tokyo', ja: '東京から', zh: '来自东京', th: 'จากโตเกียว' } },
  { key: 'specials', name: 'Shabankyo Specials', noteKey: null, translations: { en: 'Shabankyo Specials', ja: 'シャバンキョー スペシャル', zh: '招牌特色', th: 'เมนูพิเศษ' } },
  { key: 'noodles', name: 'Noodles', noteKey: null, translations: { en: 'Noodles', ja: '麺類', zh: '面食', th: 'เมนูเส้น' } },
  { key: 'rice', name: 'Fried Rice', noteKey: 'note_protein', translations: { en: 'Fried Rice', ja: 'チャーハン', zh: '炒饭', th: 'ข้าวผัด' } },
  { key: 'soups', name: 'Soups', noteKey: null, translations: { en: 'Soups', ja: 'スープ', zh: '汤品', th: 'ซุป' } },
  { key: 'sides', name: 'Sides & Sharers', noteKey: 'note_ask', translations: { en: 'Sides & Sharers', ja: 'サイド＆シェア', zh: '配菜与分享', th: 'เครื่องเคียงและจานแชร์' } },
  { key: 'desserts', name: 'Desserts', noteKey: null, translations: { en: 'Desserts', ja: 'デザート', zh: '甜品', th: 'ของหวาน' } },
];

interface DishSeed {
  slug: string;
  cat: string;
  name: string;
  priceMinor: number | null;
  sub?: string;
  hasProtein?: boolean;
  hasBase?: boolean;
  hasSpice?: boolean;
  isSpecial?: boolean;
  station: PrepStation;
  allergens?: Allergen[];
}

const slugify = (s: string): string =>
  s
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const item = (
  cat: string,
  name: string,
  pricePounds: number | null,
  station: PrepStation,
  opts: Partial<Omit<DishSeed, 'slug' | 'cat' | 'name' | 'priceMinor' | 'station'>> = {},
): DishSeed => ({
  slug: slugify(name),
  cat,
  name,
  priceMinor: pricePounds == null ? null : Math.round(pricePounds * 100),
  station,
  ...opts,
});

const MENU_ITEMS: DishSeed[] = [
  item('wait', 'Prawn Crackers', 3.99, 'FRYER', { allergens: ['CRUSTACEANS'] }),

  item('starters', 'Salt & Pepper Squid', 5.99, 'FRYER', { allergens: ['MOLLUSCS', 'GLUTEN'] }),
  item('starters', 'Chicken Wings', 5.99, 'FRYER', { hasSpice: true, allergens: ['SESAME', 'SOYA'] }),
  item('starters', 'Chicken Momo', 5.99, 'PASS', { allergens: ['GLUTEN', 'SESAME'] }),
  item('starters', 'Vegetable Momo', 4.99, 'PASS', { allergens: ['GLUTEN', 'SESAME'] }),
  item('starters', 'Chicken Satay', 5.5, 'GRILL', { allergens: ['PEANUTS', 'SOYA'] }),
  item('starters', 'Papaya Salad', 5.99, 'COLD', { allergens: ['PEANUTS', 'FISH'] }),
  item('starters', 'Chicken Goodie Parcel', 5.5, 'FRYER', { allergens: ['GLUTEN', 'SOYA'] }),
  item('starters', 'Golden Dynamite Chicken', 4.99, 'FRYER', { allergens: ['GLUTEN', 'EGGS'] }),
  item('starters', 'Crispy Prawn Bites', 5.99, 'FRYER', { allergens: ['CRUSTACEANS', 'GLUTEN'] }),
  item('starters', 'Bang Bang Cauliflower', 4.99, 'FRYER', { allergens: ['GLUTEN', 'SESAME'] }),
  item('starters', 'Vegetable Spring Roll', 4.99, 'FRYER', { allergens: ['GLUTEN', 'SOYA'] }),
  item('starters', 'Edamame Beans', 4.99, 'COLD', { allergens: ['SOYA', 'SESAME'] }),

  item('shanghai', 'Honey Garlic', 9.99, 'WOK', { hasProtein: true, hasBase: true, allergens: ['SOYA', 'SESAME'] }),
  item('shanghai', 'Chilli Chicken', 9.99, 'WOK', { hasBase: true, allergens: ['SOYA', 'GLUTEN'] }),
  item('shanghai', 'Crispy Chilli Tofu', 8.99, 'WOK', { hasBase: true, allergens: ['SOYA', 'GLUTEN'] }),
  item('shanghai', 'Sweet & Sour', 9.99, 'WOK', { hasProtein: true, hasBase: true, allergens: ['SOYA'] }),
  item('shanghai', 'Manchurian', 9.99, 'WOK', { hasProtein: true, hasBase: true, allergens: ['SOYA', 'CELERY'] }),
  item('shanghai', 'Schezwan', 9.99, 'WOK', { hasProtein: true, hasBase: true, allergens: ['SOYA', 'SESAME'] }),

  item('bangkok', 'Thai Red Curry', 9.99, 'WOK', { sub: 'curries', hasBase: true, allergens: ['FISH'] }),
  item('bangkok', 'Thai Green Curry', 9.99, 'WOK', { sub: 'curries', hasBase: true, allergens: ['FISH'] }),
  item('bangkok', 'Massaman Curry', 9.99, 'WOK', { sub: 'curries', hasBase: true, allergens: ['PEANUTS', 'FISH'] }),
  item('bangkok', 'Thai Forest Curry', 9.99, 'WOK', { sub: 'curries', hasBase: true, allergens: ['FISH'] }),
  item('bangkok', 'Thai Kra Pao', 9.99, 'WOK', { sub: 'stir', hasProtein: true, hasBase: true, allergens: ['SOYA', 'EGGS'] }),
  item('bangkok', 'Cashew Stir Fry', 9.99, 'WOK', { sub: 'stir', hasProtein: true, hasBase: true, allergens: ['NUTS', 'SOYA'] }),
  item('bangkok', 'Crispy Coated Glazed Chicken', 9.99, 'WOK', { sub: 'stir', hasBase: true, allergens: ['GLUTEN', 'SESAME', 'SOYA'] }),
  item('bangkok', 'Crispy Seafood Stir-Fry', 12.99, 'WOK', { sub: 'stir', hasBase: true, allergens: ['CRUSTACEANS', 'MOLLUSCS', 'FISH'] }),

  item('tokyo', 'Donburi', 9.99, 'WOK', { allergens: ['SOYA', 'EGGS', 'SESAME'] }),
  item('tokyo', 'Katsu', 9.99, 'FRYER', { allergens: ['GLUTEN', 'EGGS', 'SOYA'] }),
  item('tokyo', 'Teriyaki', 9.99, 'GRILL', { allergens: ['SOYA', 'SESAME'] }),
  item('tokyo', 'Tori Yasai Itame', 9.99, 'WOK', { allergens: ['SOYA'] }),

  item('specials', 'Three Flavour Fish', 13.99, 'WOK', { isSpecial: true, allergens: ['FISH', 'SOYA'] }),
  item('specials', 'Tamarind Duck Confit', 14.99, 'GRILL', { isSpecial: true, allergens: ['SOYA', 'SESAME'] }),
  item('specials', 'Lamb Shanks', 18.99, 'WOK', { isSpecial: true, allergens: ['CELERY'] }),

  item('noodles', 'Pad Thai', 9.99, 'WOK', { allergens: ['PEANUTS', 'EGGS', 'FISH'] }),
  item('noodles', 'Pad See Ew', 9.99, 'WOK', { allergens: ['SOYA', 'EGGS', 'GLUTEN'] }),
  item('noodles', 'Yakisoba', 9.99, 'WOK', { allergens: ['GLUTEN', 'SOYA'] }),
  item('noodles', 'Chicken & Mushroom Yaki Udon', 9.99, 'WOK', { allergens: ['GLUTEN', 'SOYA'] }),
  item('noodles', 'Chow Mein', 9.99, 'WOK', { allergens: ['GLUTEN', 'SOYA', 'SESAME'] }),

  item('rice', 'Thai Fried Rice', 8.99, 'WOK', { hasProtein: true, allergens: ['EGGS', 'SOYA'] }),
  item('rice', 'Japanese Fried Rice', 8.99, 'WOK', { hasProtein: true, allergens: ['EGGS', 'SOYA'] }),
  item('rice', 'Chinese Fried Rice', 8.99, 'WOK', { hasProtein: true, allergens: ['EGGS', 'SOYA'] }),

  item('soups', 'Tom Yum Soup', 9.99, 'WOK', { allergens: ['CRUSTACEANS', 'FISH'] }),
  item('soups', 'Chicken Miso Ramen', 9.99, 'WOK', { allergens: ['SOYA', 'GLUTEN', 'EGGS', 'SESAME'] }),

  item('sides', 'Rice', null, 'PASS'),
  item('sides', 'Egg Fried Rice', null, 'WOK', { allergens: ['EGGS'] }),
  item('sides', 'Chips', null, 'FRYER'),
  item('sides', 'Salt & Pepper Chips', null, 'FRYER'),
  item('sides', 'Salt & Pepper Spiced Bag', null, 'FRYER', { allergens: ['GLUTEN'] }),
  item('sides', 'Curry Sauce', null, 'PASS', { allergens: ['GLUTEN'] }),
  item('sides', 'Sweet & Sour Sauce', null, 'PASS'),

  item('desserts', 'Cheesecake', 4.99, 'DESSERT', { allergens: ['MILK', 'GLUTEN', 'EGGS'] }),
  item('desserts', 'Mochi Balls', null, 'DESSERT', { allergens: ['MILK', 'SOYA'] }),
  item('desserts', 'Chocolate Cake', null, 'DESSERT', { allergens: ['MILK', 'GLUTEN', 'EGGS'] }),
  item('desserts', 'Matilda Cake', null, 'DESSERT', { allergens: ['MILK', 'GLUTEN', 'EGGS'] }),
  item('desserts', 'Ice Cream', null, 'DESSERT', { allergens: ['MILK'] }),
];

const OPENING_HOURS: Array<[number, string, string]> = [
  [0, '12:00', '21:30'],
  [1, '12:00', '22:00'],
  [2, '12:00', '22:00'],
  [3, '12:00', '22:00'],
  [4, '12:00', '22:00'],
  [5, '12:00', '23:00'],
  [6, '12:00', '23:00'],
];

const DEFAULT_GROUND_FIXTURES = [
  { id: 'fx-window', type: 'WINDOW', label: 'Street Window', x: 40, y: 12, width: 520, height: 24, rotationDeg: 0 },
  { id: 'fx-bar', type: 'BAR', label: 'Drinks & Sushi Bar', x: 790, y: 40, width: 130, height: 260, rotationDeg: 0 },
  { id: 'fx-entrance', type: 'ENTRANCE', label: 'Main Entrance', x: 40, y: 516, width: 170, height: 32, rotationDeg: 0 },
  { id: 'fx-patio', type: 'PATIO', label: 'Garden Patio', x: 540, y: 400, width: 380, height: 140, rotationDeg: 0 },
];

const ZONES = [
  { key: 'window', name: 'Window', sortOrder: 1, translations: { en: 'Window', ja: '窓際', zh: '靠窗', th: 'ริมหน้าต่าง' } },
  { key: 'main', name: 'Main floor', sortOrder: 2, translations: { en: 'Main floor', ja: 'メインフロア', zh: '大厅', th: 'โซนหลัก' } },
  { key: 'booth', name: 'Booths', sortOrder: 3, translations: { en: 'Booths', ja: 'ボックス席', zh: '卡座', th: 'บูธ' } },
  { key: 'patio', name: 'Patio', sortOrder: 4, translations: { en: 'Patio', ja: 'テラス', zh: '露台', th: 'ลานด้านนอก' } },
];

const TABLES: Array<{
  tableNumber: number;
  minSeats: number;
  seats: number;
  zone: string;
  shape: 'RECTANGLE' | 'SQUARE' | 'ROUND' | 'BOOTH' | 'BAR';
  posX: number;
  posY: number;
  width: number;
  height: number;
  panoYaw: number;
  panoPitch: number;
}> = [
  { tableNumber: 1, minSeats: 1, seats: 2, zone: 'window', shape: 'ROUND', posX: 60, posY: 60, width: 96, height: 96, panoYaw: -35, panoPitch: -18 },
  { tableNumber: 2, minSeats: 1, seats: 2, zone: 'window', shape: 'ROUND', posX: 260, posY: 60, width: 96, height: 96, panoYaw: -5, panoPitch: -18 },
  { tableNumber: 3, minSeats: 1, seats: 2, zone: 'main', shape: 'RECTANGLE', posX: 60, posY: 180, width: 124, height: 84, panoYaw: -68, panoPitch: -24 },
  { tableNumber: 4, minSeats: 1, seats: 2, zone: 'main', shape: 'RECTANGLE', posX: 240, posY: 180, width: 124, height: 84, panoYaw: -28, panoPitch: -28 },
  { tableNumber: 5, minSeats: 1, seats: 4, zone: 'main', shape: 'RECTANGLE', posX: 420, posY: 180, width: 124, height: 84, panoYaw: 14, panoPitch: -26 },
  { tableNumber: 6, minSeats: 1, seats: 4, zone: 'main', shape: 'RECTANGLE', posX: 600, posY: 180, width: 124, height: 84, panoYaw: 52, panoPitch: -22 },
  { tableNumber: 7, minSeats: 1, seats: 4, zone: 'main', shape: 'RECTANGLE', posX: 60, posY: 296, width: 124, height: 84, panoYaw: -105, panoPitch: -24 },
  { tableNumber: 8, minSeats: 1, seats: 4, zone: 'main', shape: 'RECTANGLE', posX: 260, posY: 296, width: 124, height: 84, panoYaw: -140, panoPitch: -22 },
  { tableNumber: 9, minSeats: 2, seats: 6, zone: 'booth', shape: 'BOOTH', posX: 60, posY: 420, width: 160, height: 92, panoYaw: 155, panoPitch: -20 },
  { tableNumber: 10, minSeats: 2, seats: 6, zone: 'booth', shape: 'BOOTH', posX: 280, posY: 420, width: 160, height: 92, panoYaw: 122, panoPitch: -20 },
  { tableNumber: 11, minSeats: 1, seats: 4, zone: 'patio', shape: 'ROUND', posX: 580, posY: 426, width: 96, height: 96, panoYaw: 88, panoPitch: -18 },
  { tableNumber: 12, minSeats: 1, seats: 4, zone: 'patio', shape: 'ROUND', posX: 750, posY: 426, width: 96, height: 96, panoYaw: -168, panoPitch: -18 },
];

const DEV_STAFF: Array<{
  name: string;
  email: string;
  role: StaffRole;
  password: string;
  pin: string;
}> = [
  { name: 'Shabankyo Owner', email: 'owner@shabankyo.local', role: 'OWNER', password: 'shabankyo-owner-dev', pin: '1111' },
  { name: 'Floor Manager', email: 'manager@shabankyo.local', role: 'MANAGER', password: 'shabankyo-manager-dev', pin: '2222' },
  { name: 'Front Waiter', email: 'waiter@shabankyo.local', role: 'WAITER', password: 'shabankyo-waiter-dev', pin: '3333' },
  { name: 'Head Wok Chef', email: 'kitchen@shabankyo.local', role: 'KITCHEN', password: 'shabankyo-kitchen-dev', pin: '4444' },
  { name: 'Till Cashier', email: 'cashier@shabankyo.local', role: 'CASHIER', password: 'shabankyo-cashier-dev', pin: '5555' },
];

export async function seedTenantDatabase(
  db: TenantPrismaClient,
  options: SeedTenantOptions = {},
): Promise<void> {
  if (options.databaseUrl) {
    assertSafeToSeed(options.databaseUrl, options.force ?? false);
  }

  const restaurantName = options.name ?? 'Shabankyo';
  const tagline = options.tagline ?? 'A taste of Japan, Thailand and China';

  await db.settings.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      name: restaurantName,
      tagline,
      addressLine1: '[Street address]',
      cityPostcode: '[Town / City], [Postcode]',
      country: 'United Kingdom',
      phone: '01632 960 123',
      email: 'hello@yourdomain.co.uk',
      vatNumber: 'GB 000 0000 00',
      currency: 'GBP',
      currencySymbol: '£',
      vatRateBp: 2000,
      pricesIncludeVat: true,
      bookingMinutes: 120,
      bookingSlotIntervalMin: 30,
      bookingCutoffMin: 30,
      noShowGraceMin: 20,
      autoAcceptOnlineOrders: true,
      requireTableCleaning: false,
      allowGuestTablePick: true,
      kdsWarnMinutes: 15,
      kdsLateMinutes: 25,
      displayFadeMinutes: 5,
      retentionDays: 365,
      timezone: 'Europe/London',
      supportedLocales: ['en', 'ja', 'zh', 'th'],
      themeTokens: DEFAULT_THEME_TOKENS,
      socialLinks: {
        instagram: '#/',
        facebook: '#/',
        tiktok: '#/',
      },
    },
  });

  await db.featureFlags.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      kds: true,
      hallScreen: true,
      onlineOrdering: true,
      reservations: true,
      stripe: false,
      threeHero: false,
      floor360: true,
      guestHub: true,
    },
  });

  await db.orderSequence.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      lastNumber: 1042,
    },
  });

  for (const [weekday, openTime, closeTime] of OPENING_HOURS) {
    await db.openingHours.upsert({
      where: { weekday },
      update: {},
      create: { weekday, openTime, closeTime, isClosed: false },
    });
  }

  if (options.ownerCredentials) {
    const owner = options.ownerCredentials;
    const normalizedEmail = owner.email.trim().toLowerCase();
    const existingOwner = await db.staffUser.findUnique({ where: { email: normalizedEmail } });
    if (!existingOwner) {
      const [passwordHash, pinHash] = await Promise.all([
        hashSecret(owner.password),
        hashSecret(owner.pin),
      ]);
      await db.staffUser.create({
        data: {
          name: owner.name.trim(),
          email: normalizedEmail,
          role: 'OWNER',
          passwordHash,
          pinHash,
          active: true,
        },
      });
    }
  } else if (!options.skipDemoStaff) {
    for (const staff of DEV_STAFF) {
      const existing = await db.staffUser.findUnique({ where: { email: staff.email } });
      if (!existing) {
        const [passwordHash, pinHash] = await Promise.all([
          hashSecret(staff.password),
          hashSecret(staff.pin),
        ]);
        await db.staffUser.create({
          data: {
            name: staff.name,
            email: staff.email,
            role: staff.role,
            passwordHash,
            pinHash,
            active: true,
          },
        });
      }
    }
  }

  if (options.minimal) {
    return;
  }

  // Default Ground Floor, Zones & 12 Tables
  const groundFloor = await db.floor.upsert({
    where: { key: 'ground' },
    update: {},
    create: {
      key: 'ground',
      name: 'Ground Floor',
      level: 0,
      canvasWidth: 960,
      canvasHeight: 560,
      fixtures: DEFAULT_GROUND_FIXTURES,
      panorama360Url: '/panoramas/shabankyo-ground-360.jpg',
      isActive: true,
      sortOrder: 1,
    },
  });

  const zoneIds = new Map<string, string>();
  for (const z of ZONES) {
    const zone = await db.floorZone.upsert({
      where: { key: z.key },
      update: {},
      create: {
        key: z.key,
        name: z.name,
        floorId: groundFloor.id,
        sortOrder: z.sortOrder,
        translations: z.translations,
      },
    });
    zoneIds.set(z.key, zone.id);
  }

  for (const tbl of TABLES) {
    const zoneId = zoneIds.get(tbl.zone);
    if (!zoneId) continue;
    await db.diningTable.upsert({
      where: { tableNumber: tbl.tableNumber },
      update: {},
      create: {
        tableNumber: tbl.tableNumber,
        minSeats: tbl.minSeats,
        seats: tbl.seats,
        floorId: groundFloor.id,
        zoneId,
        shape: tbl.shape,
        posX: tbl.posX,
        posY: tbl.posY,
        width: tbl.width,
        height: tbl.height,
        rotationDeg: 0,
        panoYaw: tbl.panoYaw,
        panoPitch: tbl.panoPitch,
        status: 'AVAILABLE',
        isActive: true,
      },
    });
  }

  // Default combinable group (Tables 5 + 6) if none configured yet
  const existingCombinations = await db.combinableTableGroup.count();
  if (existingCombinations === 0) {
    const [t5, t6] = await Promise.all([
      db.diningTable.findUnique({ where: { tableNumber: 5 }, select: { id: true } }),
      db.diningTable.findUnique({ where: { tableNumber: 6 }, select: { id: true } }),
    ]);
    if (t5 && t6) {
      await db.combinableTableGroup.create({
        data: {
          name: 'Tables 5 + 6 (Group Dining)',
          floorId: groundFloor.id,
          tableIds: [t5.id, t6.id],
          minSeats: 5,
          maxSeats: 8,
          isActive: true,
        },
      });
    }
  }

  // Modifier Groups & Options
  const proteinGroup = await db.modifierGroup.upsert({
    where: { key: 'protein' },
    update: {},
    create: {
      key: 'protein',
      name: 'Protein',
      required: true,
      multiSelect: false,
      sortOrder: 1,
      translations: { en: 'Protein', ja: '具材', zh: '主料', th: 'เนื้อสัตว์' },
    },
  });
  for (const opt of [
    { key: 'chicken', label: 'Chicken', priceMinor: 0, isDefault: true, sortOrder: 1 },
    { key: 'prawn', label: 'Prawn', priceMinor: 0, isDefault: false, sortOrder: 2 },
    { key: 'tofu', label: 'Tofu', priceMinor: 0, isDefault: false, sortOrder: 3 },
  ]) {
    await db.modifierOption.upsert({
      where: { groupId_key: { groupId: proteinGroup.id, key: opt.key } },
      update: {},
      create: { groupId: proteinGroup.id, ...opt },
    });
  }

  const baseGroup = await db.modifierGroup.upsert({
    where: { key: 'base' },
    update: {},
    create: {
      key: 'base',
      name: 'Base',
      required: true,
      multiSelect: false,
      sortOrder: 2,
      translations: { en: 'Base', ja: 'ベース', zh: '主食', th: 'ข้าว / เส้น' },
    },
  });
  for (const opt of [
    { key: 'steamed', label: 'Steamed rice', priceMinor: 0, isDefault: true, sortOrder: 1 },
    { key: 'efr', label: 'Egg fried rice', priceMinor: 100, isDefault: false, sortOrder: 2 },
    { key: 'noodles', label: 'Noodles', priceMinor: 100, isDefault: false, sortOrder: 3 },
  ]) {
    await db.modifierOption.upsert({
      where: { groupId_key: { groupId: baseGroup.id, key: opt.key } },
      update: {},
      create: { groupId: baseGroup.id, ...opt },
    });
  }

  const spiceGroup = await db.modifierGroup.upsert({
    where: { key: 'spice' },
    update: {},
    create: {
      key: 'spice',
      name: 'Spice',
      required: true,
      multiSelect: false,
      sortOrder: 3,
      translations: { en: 'Spice', ja: '辛さ', zh: '辣度', th: 'ความเผ็ด' },
    },
  });
  for (const opt of [
    { key: 'regular', label: 'Regular', priceMinor: 0, isDefault: true, sortOrder: 1 },
    { key: 'fiery', label: 'Fiery chilli', priceMinor: 0, isDefault: false, sortOrder: 2 },
  ]) {
    await db.modifierOption.upsert({
      where: { groupId_key: { groupId: spiceGroup.id, key: opt.key } },
      update: {},
      create: { groupId: spiceGroup.id, ...opt },
    });
  }

  // Categories & 56 Menu Items
  const catIds = new Map<string, string>();
  for (let i = 0; i < CATEGORIES.length; i++) {
    const c = CATEGORIES[i]!;
    const created = await db.menuCategory.upsert({
      where: { key: c.key },
      update: {},
      create: {
        key: c.key,
        name: c.name,
        noteKey: c.noteKey,
        sortOrder: i + 1,
        isActive: true,
        translations: c.translations,
      },
    });
    catIds.set(c.key, created.id);
  }

  for (let i = 0; i < MENU_ITEMS.length; i++) {
    const m = MENU_ITEMS[i]!;
    const categoryId = catIds.get(m.cat);
    if (!categoryId) continue;

    const dish = await db.menuItem.upsert({
      where: { slug: m.slug },
      update: {},
      create: {
        slug: m.slug,
        categoryId,
        name: m.name,
        priceMinor: m.priceMinor,
        subgroup: m.sub ?? null,
        hasProtein: Boolean(m.hasProtein),
        hasBase: Boolean(m.hasBase),
        hasSpice: Boolean(m.hasSpice),
        isAvailable: true,
        isSpecial: Boolean(m.isSpecial),
        sortOrder: i + 1,
        prepStation: m.station,
        allergens: m.allergens ?? [],
      },
    });

    const links: Array<{ groupId: string; order: number }> = [];
    if (m.hasProtein) links.push({ groupId: proteinGroup.id, order: 1 });
    if (m.hasBase) links.push({ groupId: baseGroup.id, order: 2 });
    if (m.hasSpice) links.push({ groupId: spiceGroup.id, order: 3 });

    for (const link of links) {
      await db.menuItemModifierGroup.upsert({
        where: {
          menuItemId_modifierGroupId: {
            menuItemId: dish.id,
            modifierGroupId: link.groupId,
          },
        },
        update: {},
        create: {
          menuItemId: dish.id,
          modifierGroupId: link.groupId,
          sortOrder: link.order,
        },
      });
    }
  }

  // Promos
  for (const promo of [
    { code: 'SHABANKYO10', description: '10% off your order', percentOff: 10 },
    { code: 'STUDENT15', description: 'Student deal: 15% off', percentOff: 15 },
  ]) {
    await db.promo.upsert({
      where: { code: promo.code },
      update: {},
      create: {
        code: promo.code,
        description: promo.description,
        percentOff: promo.percentOff,
        active: true,
      },
    });
  }

  // Offers (8 items from prototype OFFERS)
  const offers: Array<{
    slug: string;
    type: OfferType;
    title: string;
    description: string;
    meta?: string;
    promoCode?: string;
    eventTime?: string;
    bookingPrefill?: Record<string, unknown>;
  }> = [
    {
      slug: 'midweek',
      type: 'FOOD',
      title: 'Midweek Set Menu',
      description: 'Any starter with any Shanghai, Bangkok or Tokyo main. A proper lunch without the weekend wait.',
      meta: 'Mon – Thu · 12:00 – 17:00 · £13.50 per person',
    },
    {
      slug: 'tasting',
      type: 'EVENT',
      title: 'Three Cities Tasting Night',
      description: 'Six small plates that travel from Shanghai to Bangkok to Tokyo, served course by course for the whole table.',
      eventTime: '19:00',
    },
    {
      slug: 'ten',
      type: 'PROMO',
      title: '10% off your order',
      description: 'Use this code in the basket when you order online, or quote it at the till.',
      promoCode: 'SHABANKYO10',
      meta: 'Online and in restaurant',
    },
    {
      slug: 'happy',
      type: 'FOOD',
      title: 'Happy Hour Small Plates',
      description: 'Three starters to share for £14. Squid, satay, momo, spring rolls: build your own trio.',
      meta: 'Every day · 15:00 – 18:00',
    },
    {
      slug: 'live',
      type: 'EVENT',
      title: 'Live Acoustic Friday',
      description: 'An unplugged set in the main room from 7.30pm. Booking recommended for tables near the window.',
      eventTime: '19:30',
    },
    {
      slug: 'student',
      type: 'PROMO',
      title: 'Student deal: 15% off',
      description: 'Show a valid student ID at the till, or use the code when you order for collection.',
      promoCode: 'STUDENT15',
      meta: 'Sun – Thu · valid student ID required',
    },
    {
      slug: 'winter',
      type: 'EVENT',
      title: 'Seasonal Tasting: Broths & Curries',
      description: 'A warming set menu of soups, ramen and slow curries, with a welcome drink on arrival.',
      eventTime: '18:30',
    },
    {
      slug: 'group',
      type: 'FOOD',
      title: 'Group Feast for 6',
      description: 'A sharing spread across all three cities for booths of six. Ask about set pricing when you book.',
      meta: 'Book a booth (Tables 9 – 10)',
      bookingPrefill: { party: 6, notes: 'Group Feast' },
    },
  ];

  for (let i = 0; i < offers.length; i++) {
    const o = offers[i]!;
    await db.offer.upsert({
      where: { slug: o.slug },
      update: {},
      create: {
        slug: o.slug,
        type: o.type,
        title: o.title,
        description: o.description,
        meta: o.meta ?? null,
        promoCode: o.promoCode ?? null,
        eventTime: o.eventTime ?? null,
        bookingPrefill: (o.bookingPrefill as object | undefined) ?? undefined,
        active: true,
        sortOrder: i + 1,
      },
    });
  }

  // Default dev hall-display device token
  const devDisplayHash = hashDeviceToken(DEFAULT_DEV_DISPLAY_TOKEN);
  await db.deviceToken.upsert({
    where: { tokenHash: devDisplayHash },
    update: { active: true },
    create: {
      name: 'Main Hall TV',
      purpose: 'HALL_DISPLAY',
      tokenHash: devDisplayHash,
      active: true,
    },
  });
}
