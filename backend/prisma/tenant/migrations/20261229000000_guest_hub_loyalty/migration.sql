-- CreateEnum
CREATE TYPE "LoyaltyEventType" AS ENUM ('ENROLL', 'EARN_STAMP', 'REDEEM_REWARD', 'ADJUST');

-- CreateEnum
CREATE TYPE "FeedbackCategory" AS ENUM ('FOOD', 'SERVICE', 'AMBIENCE', 'IDEA', 'OTHER');

-- CreateEnum
CREATE TYPE "FeedbackStatus" AS ENUM ('NEW', 'REVIEWED', 'RESOLVED');

-- AlterTable
ALTER TABLE "Settings" ADD COLUMN "guestHubConfig" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "FeatureFlags" ADD COLUMN "guestHub" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Customer"
ADD COLUMN "birthdayMonth" INTEGER,
ADD COLUMN "birthdayDay" INTEGER,
ADD COLUMN "memberCode" TEXT,
ADD COLUMN "stamps" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "lifetimeStamps" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "rewardsEarned" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "rewardsRedeemed" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE UNIQUE INDEX "Customer_memberCode_key" ON "Customer"("memberCode");

-- CreateTable
CREATE TABLE "LoyaltyEvent" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "type" "LoyaltyEventType" NOT NULL,
    "stampsDelta" INTEGER NOT NULL DEFAULT 0,
    "orderId" TEXT,
    "staffId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoyaltyEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LoyaltyEvent_customerId_createdAt_idx" ON "LoyaltyEvent"("customerId", "createdAt");

-- CreateTable
CREATE TABLE "GuestFeedback" (
    "id" TEXT NOT NULL,
    "rating" INTEGER,
    "category" "FeedbackCategory" NOT NULL DEFAULT 'IDEA',
    "message" TEXT NOT NULL,
    "guestName" TEXT,
    "guestEmail" TEXT,
    "tableNumber" INTEGER,
    "status" "FeedbackStatus" NOT NULL DEFAULT 'NEW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuestFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GuestFeedback_status_createdAt_idx" ON "GuestFeedback"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "LoyaltyEvent" ADD CONSTRAINT "LoyaltyEvent_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEvent" ADD CONSTRAINT "LoyaltyEvent_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
