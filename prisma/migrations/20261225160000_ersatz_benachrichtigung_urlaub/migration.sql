-- CreateEnum
CREATE TYPE "OfferState" AS ENUM ('OPEN', 'ACCEPTED', 'DECLINED', 'CLOSED');

-- CreateEnum
CREATE TYPE "PeriodKind" AS ENUM ('SCHOOL_HOLIDAY', 'BLOCKED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "calendarHash" TEXT,
ADD COLUMN     "notifyEmail" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyPush" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "link" TEXT,
ADD COLUMN     "teaser" TEXT;

-- AlterTable
ALTER TABLE "message_recipients" ADD COLUMN     "deliveredAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "push_devices" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "server_settings" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "server_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "shift_offers" (
    "id" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "askedBy" TEXT NOT NULL,
    "state" "OfferState" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMP(3),

    CONSTRAINT "shift_offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calendar_periods" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" "PeriodKind" NOT NULL,
    "name" TEXT NOT NULL,
    "dateFrom" DATE NOT NULL,
    "dateTo" DATE NOT NULL,

    CONSTRAINT "calendar_periods_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "push_devices_endpoint_key" ON "push_devices"("endpoint");

-- CreateIndex
CREATE INDEX "push_devices_userId_idx" ON "push_devices"("userId");

-- CreateIndex
CREATE INDEX "shift_offers_userId_state_idx" ON "shift_offers"("userId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "shift_offers_shiftId_userId_key" ON "shift_offers"("shiftId", "userId");

-- CreateIndex
CREATE INDEX "calendar_periods_organizationId_dateFrom_idx" ON "calendar_periods"("organizationId", "dateFrom");

-- CreateIndex
CREATE UNIQUE INDEX "users_calendarHash_key" ON "users"("calendarHash");

-- CreateIndex
CREATE INDEX "message_recipients_deliveredAt_idx" ON "message_recipients"("deliveredAt");

-- AddForeignKey
ALTER TABLE "push_devices" ADD CONSTRAINT "push_devices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_offers" ADD CONSTRAINT "shift_offers_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "shifts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_offers" ADD CONSTRAINT "shift_offers_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_periods" ADD CONSTRAINT "calendar_periods_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Bestehende Nachrichten gelten als zugestellt.
UPDATE "message_recipients" SET "deliveredAt" = CURRENT_TIMESTAMP;
