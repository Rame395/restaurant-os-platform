-- AlterEnum
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'QR_PAY';

-- AlterTable
ALTER TABLE "CashDrawerShift" ADD COLUMN "qrPaySalesMinor" INTEGER NOT NULL DEFAULT 0;
