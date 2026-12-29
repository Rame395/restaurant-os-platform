-- CreateTable
CREATE TABLE "StaffPasswordResetToken" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffPasswordResetToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StaffPasswordResetToken_tokenHash_key" ON "StaffPasswordResetToken"("tokenHash");

-- CreateIndex
CREATE INDEX "StaffPasswordResetToken_staffId_expiresAt_idx" ON "StaffPasswordResetToken"("staffId", "expiresAt");

-- CreateIndex
CREATE INDEX "StaffPasswordResetToken_expiresAt_idx" ON "StaffPasswordResetToken"("expiresAt");

-- AddForeignKey
ALTER TABLE "StaffPasswordResetToken" ADD CONSTRAINT "StaffPasswordResetToken_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
