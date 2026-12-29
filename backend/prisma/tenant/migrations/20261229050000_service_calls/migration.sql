-- CreateEnum
CREATE TYPE "ServiceCallReason" AS ENUM ('BILL', 'WAITER', 'WATER', 'CUTLERY', 'ALLERGY_QUESTION');

-- CreateEnum
CREATE TYPE "ServiceCallStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED');

-- CreateTable
CREATE TABLE "ServiceCall" (
    "id" TEXT NOT NULL,
    "tableId" TEXT,
    "tableNumber" INTEGER NOT NULL,
    "reason" "ServiceCallReason" NOT NULL,
    "note" TEXT,
    "status" "ServiceCallStatus" NOT NULL DEFAULT 'OPEN',
    "acknowledgedById" TEXT,
    "acknowledgedByName" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceCall_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ServiceCall_status_createdAt_idx" ON "ServiceCall"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ServiceCall_tableNumber_status_idx" ON "ServiceCall"("tableNumber", "status");

-- AddForeignKey
ALTER TABLE "ServiceCall" ADD CONSTRAINT "ServiceCall_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "DiningTable"("id") ON DELETE SET NULL ON UPDATE CASCADE;
