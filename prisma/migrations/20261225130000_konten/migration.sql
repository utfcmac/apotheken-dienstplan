-- AlterTable
ALTER TABLE "organizations" DROP COLUMN "nameFormat";

-- AlterTable
ALTER TABLE "time_settings" DROP COLUMN "trackingOptions",
DROP COLUMN "useCategories",
DROP COLUMN "warningsEnabled",
DROP COLUMN "warningsMaxHours",
DROP COLUMN "watchAutoStop",
DROP COLUMN "whoCanUse";

-- DropEnum
DROP TYPE "NameFormat";

-- DropEnum
DROP TYPE "WhoCanUse";

-- CreateTable
CREATE TABLE "contract_periods" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "validFrom" DATE NOT NULL,
    "hoursPerWeek" DOUBLE PRECISION NOT NULL,
    "workDays" INTEGER[],

    CONSTRAINT "contract_periods_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "contract_periods_memberId_validFrom_key" ON "contract_periods"("memberId", "validFrom");

-- AddForeignKey
ALTER TABLE "contract_periods" ADD CONSTRAINT "contract_periods_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "organization_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

