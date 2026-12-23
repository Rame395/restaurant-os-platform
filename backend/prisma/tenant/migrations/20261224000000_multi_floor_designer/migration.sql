-- CreateEnum
CREATE TYPE "TableShape" AS ENUM ('RECTANGLE', 'SQUARE', 'ROUND', 'BOOTH', 'BAR');

-- AlterTable
ALTER TABLE "Settings" ADD COLUMN     "allowGuestTablePick" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "Floor" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 0,
    "canvasWidth" INTEGER NOT NULL DEFAULT 960,
    "canvasHeight" INTEGER NOT NULL DEFAULT 560,
    "fixtures" JSONB NOT NULL DEFAULT '[]',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Floor_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "FloorZone" ADD COLUMN     "floorId" TEXT;

-- AlterTable
ALTER TABLE "DiningTable"
    ADD COLUMN     "floorId" TEXT,
    ADD COLUMN     "height" INTEGER NOT NULL DEFAULT 84,
    ADD COLUMN     "label" TEXT,
    ADD COLUMN     "minSeats" INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN     "rotationDeg" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN     "shape" "TableShape" NOT NULL DEFAULT 'RECTANGLE',
    ADD COLUMN     "width" INTEGER NOT NULL DEFAULT 112;

-- CreateIndex
CREATE UNIQUE INDEX "Floor_key_key" ON "Floor"("key");
CREATE INDEX "Floor_sortOrder_idx" ON "Floor"("sortOrder");
CREATE INDEX "Floor_level_idx" ON "Floor"("level");
CREATE INDEX "FloorZone_floorId_idx" ON "FloorZone"("floorId");
CREATE INDEX "DiningTable_floorId_idx" ON "DiningTable"("floorId");

-- AddForeignKey
ALTER TABLE "FloorZone" ADD CONSTRAINT "FloorZone_floorId_fkey" FOREIGN KEY ("floorId") REFERENCES "Floor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DiningTable" ADD CONSTRAINT "DiningTable_floorId_fkey" FOREIGN KEY ("floorId") REFERENCES "Floor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Seed default Ground Floor with architectural landmarks & backfill existing zones/tables
INSERT INTO "Floor" ("id", "key", "name", "level", "canvasWidth", "canvasHeight", "fixtures", "isActive", "sortOrder", "createdAt", "updatedAt")
VALUES (
  'floor_ground',
  'ground',
  'Ground Floor',
  0,
  960,
  560,
  '[
    {"id":"fx-window","type":"WINDOW","label":"Street Window","x":40,"y":12,"width":520,"height":24,"rotationDeg":0},
    {"id":"fx-bar","type":"BAR","label":"Drinks & Sushi Bar","x":790,"y":40,"width":130,"height":260,"rotationDeg":0},
    {"id":"fx-entrance","type":"ENTRANCE","label":"Main Entrance","x":40,"y":516,"width":170,"height":32,"rotationDeg":0},
    {"id":"fx-patio","type":"PATIO","label":"Garden Patio","x":540,"y":400,"width":380,"height":140,"rotationDeg":0}
  ]'::jsonb,
  true,
  1,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("key") DO NOTHING;

UPDATE "FloorZone"
SET "floorId" = (SELECT "id" FROM "Floor" WHERE "key" = 'ground' LIMIT 1)
WHERE "floorId" IS NULL;

UPDATE "DiningTable"
SET "floorId" = (SELECT "id" FROM "Floor" WHERE "key" = 'ground' LIMIT 1)
WHERE "floorId" IS NULL;

-- Convert legacy small grid coordinates (posX <= 10, posY <= 10) into canvas pixel coordinates
UPDATE "DiningTable"
SET
  "posX" = CASE
    WHEN "tableNumber" = 1 THEN 60
    WHEN "tableNumber" = 2 THEN 260
    WHEN "tableNumber" = 3 THEN 60
    WHEN "tableNumber" = 4 THEN 240
    WHEN "tableNumber" = 5 THEN 420
    WHEN "tableNumber" = 6 THEN 600
    WHEN "tableNumber" = 7 THEN 60
    WHEN "tableNumber" = 8 THEN 260
    WHEN "tableNumber" = 9 THEN 60
    WHEN "tableNumber" = 10 THEN 280
    WHEN "tableNumber" = 11 THEN 580
    WHEN "tableNumber" = 12 THEN 750
    ELSE 40 + ("posX" * 190)
  END,
  "posY" = CASE
    WHEN "tableNumber" IN (1, 2) THEN 60
    WHEN "tableNumber" IN (3, 4, 5, 6) THEN 180
    WHEN "tableNumber" IN (7, 8) THEN 296
    WHEN "tableNumber" IN (9, 10) THEN 420
    WHEN "tableNumber" IN (11, 12) THEN 426
    ELSE 60 + ("posY" * 96)
  END,
  "shape" = CASE
    WHEN "tableNumber" IN (1, 2, 11, 12) THEN 'ROUND'::"TableShape"
    WHEN "tableNumber" IN (9, 10) THEN 'BOOTH'::"TableShape"
    ELSE 'RECTANGLE'::"TableShape"
  END,
  "width" = CASE
    WHEN "tableNumber" IN (1, 2, 11, 12) THEN 96
    WHEN "tableNumber" IN (9, 10) THEN 160
    ELSE 124
  END,
  "height" = CASE
    WHEN "tableNumber" IN (1, 2, 11, 12) THEN 96
    WHEN "tableNumber" IN (9, 10) THEN 92
    ELSE 84
  END,
  "minSeats" = CASE
    WHEN "seats" >= 6 THEN 2
    ELSE 1
  END
WHERE "posX" <= 10 AND "posY" <= 10;
