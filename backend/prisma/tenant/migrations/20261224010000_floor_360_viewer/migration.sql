-- AlterTable FeatureFlags
ALTER TABLE "FeatureFlags" ADD COLUMN "floor360" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable Floor
ALTER TABLE "Floor" ADD COLUMN "panorama360Url" TEXT;

-- AlterTable DiningTable
ALTER TABLE "DiningTable"
    ADD COLUMN "panoPitch" DOUBLE PRECISION,
    ADD COLUMN "panoYaw" DOUBLE PRECISION,
    ADD COLUMN "viewPhotoUrl" TEXT;

-- Backfill bundled 360 panorama on Ground Floor
UPDATE "Floor"
SET "panorama360Url" = '/panoramas/shabankyo-ground-360.jpg'
WHERE "key" = 'ground' AND "panorama360Url" IS NULL;

-- Backfill default 360 pin angles for seeded Tables 1..12 on Ground Floor
UPDATE "DiningTable"
SET
  "panoYaw" = CASE
    WHEN "tableNumber" = 1 THEN -35
    WHEN "tableNumber" = 2 THEN -5
    WHEN "tableNumber" = 3 THEN -68
    WHEN "tableNumber" = 4 THEN -28
    WHEN "tableNumber" = 5 THEN 14
    WHEN "tableNumber" = 6 THEN 52
    WHEN "tableNumber" = 7 THEN -105
    WHEN "tableNumber" = 8 THEN -140
    WHEN "tableNumber" = 9 THEN 155
    WHEN "tableNumber" = 10 THEN 122
    WHEN "tableNumber" = 11 THEN 88
    WHEN "tableNumber" = 12 THEN -168
    ELSE "panoYaw"
  END,
  "panoPitch" = CASE
    WHEN "tableNumber" IN (1, 2, 11, 12) THEN -18
    WHEN "tableNumber" IN (3, 7) THEN -24
    WHEN "tableNumber" = 4 THEN -28
    WHEN "tableNumber" = 5 THEN -26
    WHEN "tableNumber" IN (6, 8) THEN -22
    WHEN "tableNumber" IN (9, 10) THEN -20
    ELSE "panoPitch"
  END
WHERE "tableNumber" BETWEEN 1 AND 12 AND "panoYaw" IS NULL;
