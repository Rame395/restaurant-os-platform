-- AlterTable
ALTER TABLE "StaffUser"
ADD COLUMN "permissions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "hasCustomPermissions" BOOLEAN NOT NULL DEFAULT false;
