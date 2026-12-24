-- CreateEnum
CREATE TYPE "WaitlistStatus" AS ENUM ('WAITING', 'OFFERED', 'CLAIMED', 'EXPIRED', 'CANCELLED');

-- AlterTable Floor
ALTER TABLE "Floor"
    ADD COLUMN "blueprintUrl" TEXT,
    ADD COLUMN "panoramaSpots" JSONB NOT NULL DEFAULT '[]';

-- AlterTable DiningTable
ALTER TABLE "DiningTable"
    ADD COLUMN "panoSpotId" TEXT;

-- AlterTable Reservation
ALTER TABLE "Reservation"
    ADD COLUMN "combinedTableIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- CreateTable TableHold
CREATE TABLE "TableHold" (
    "id" TEXT NOT NULL,
    "tableIds" TEXT[],
    "date" TEXT NOT NULL,
    "time" TEXT NOT NULL,
    "slotStartAt" TIMESTAMPTZ(3) NOT NULL,
    "slotEndAt" TIMESTAMPTZ(3) NOT NULL,
    "holdToken" TEXT NOT NULL,
    "partySize" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TableHold_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TableHold_holdToken_key" ON "TableHold"("holdToken");
CREATE INDEX "TableHold_date_expiresAt_idx" ON "TableHold"("date", "expiresAt");
CREATE INDEX "TableHold_expiresAt_idx" ON "TableHold"("expiresAt");

-- CreateTable CombinableTableGroup
CREATE TABLE "CombinableTableGroup" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "floorId" TEXT,
    "tableIds" TEXT[],
    "minSeats" INTEGER NOT NULL,
    "maxSeats" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CombinableTableGroup_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CombinableTableGroup_floorId_idx" ON "CombinableTableGroup"("floorId");
ALTER TABLE "CombinableTableGroup"
    ADD CONSTRAINT "CombinableTableGroup_floorId_fkey"
    FOREIGN KEY ("floorId") REFERENCES "Floor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable WaitlistEntry
CREATE TABLE "WaitlistEntry" (
    "id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "time" TEXT NOT NULL,
    "partySize" INTEGER NOT NULL,
    "preferredFloorId" TEXT,
    "preferredZoneId" TEXT,
    "guestName" TEXT NOT NULL,
    "guestPhone" TEXT NOT NULL,
    "guestEmail" TEXT NOT NULL,
    "notes" TEXT,
    "status" "WaitlistStatus" NOT NULL DEFAULT 'WAITING',
    "claimToken" TEXT NOT NULL,
    "offeredTableId" TEXT,
    "offeredAt" TIMESTAMP(3),
    "offerExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaitlistEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WaitlistEntry_claimToken_key" ON "WaitlistEntry"("claimToken");
CREATE INDEX "WaitlistEntry_date_status_idx" ON "WaitlistEntry"("date", "status");

-- CreateTable IdempotencyRecord
CREATE TABLE "IdempotencyRecord" (
    "key" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "responseBody" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "IdempotencyRecord_expiresAt_idx" ON "IdempotencyRecord"("expiresAt");

-- Seed default combinable table group (Tables 5 + 6 -> 5-8 guests) on Ground Floor if present
INSERT INTO "CombinableTableGroup" ("id", "name", "floorId", "tableIds", "minSeats", "maxSeats", "isActive", "createdAt", "updatedAt")
SELECT
  'comb_t5_t6',
  'Tables 5 + 6 (Group Dining)',
  COALESCE(t5."floorId", (SELECT "id" FROM "Floor" WHERE "key" = 'ground' LIMIT 1)),
  ARRAY[t5."id", t6."id"],
  5,
  8,
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "DiningTable" t5
JOIN "DiningTable" t6 ON t6."tableNumber" = 6
WHERE t5."tableNumber" = 5
  AND NOT EXISTS (SELECT 1 FROM "CombinableTableGroup");
