-- CreateEnum
CREATE TYPE "PrintJobType" AS ENUM ('KOT', 'BOT', 'RECEIPT');

-- CreateEnum
CREATE TYPE "PrintTicketKind" AS ENUM ('NEW', 'ADDON', 'VOID', 'REPRINT');

-- CreateEnum
CREATE TYPE "PrintJobStatus" AS ENUM ('PENDING', 'PRINTED', 'FAILED', 'CANCELLED');

-- AlterTable
ALTER TABLE "Settings" ADD COLUMN "printConfig" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "OrderLine" ADD COLUMN "printedQty" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "KotSequence" (
    "id" TEXT NOT NULL,
    "lastNumber" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KotSequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrintJob" (
    "id" TEXT NOT NULL,
    "jobType" "PrintJobType" NOT NULL DEFAULT 'KOT',
    "ticketKind" "PrintTicketKind" NOT NULL DEFAULT 'NEW',
    "ticketNumber" TEXT NOT NULL,
    "orderId" TEXT,
    "orderNumber" INTEGER NOT NULL,
    "tableNumber" INTEGER,
    "orderType" "OrderType" NOT NULL,
    "orderSource" "OrderSource" NOT NULL,
    "waiterName" TEXT,
    "guestName" TEXT,
    "status" "PrintJobStatus" NOT NULL DEFAULT 'PENDING',
    "copies" INTEGER NOT NULL DEFAULT 1,
    "paperWidthMm" INTEGER NOT NULL DEFAULT 80,
    "linesSnapshot" JSONB NOT NULL DEFAULT '[]',
    "headerNote" TEXT,
    "errorMessage" TEXT,
    "printedAt" TIMESTAMP(3),
    "printedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrintJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PrintJob_status_createdAt_idx" ON "PrintJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX "PrintJob_orderId_idx" ON "PrintJob"("orderId");

-- AddForeignKey
ALTER TABLE "PrintJob" ADD CONSTRAINT "PrintJob_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrintJob" ADD CONSTRAINT "PrintJob_printedById_fkey" FOREIGN KEY ("printedById") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
