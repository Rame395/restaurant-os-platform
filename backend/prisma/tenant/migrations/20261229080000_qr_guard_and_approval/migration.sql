ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "qrOrderGuardConfig" JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "requiresApproval" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "approvedById" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "geoDistanceMeters" INTEGER;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "geoWarning" TEXT;
CREATE INDEX IF NOT EXISTS "Order_requiresApproval_status_idx" ON "Order"("requiresApproval", "status");
