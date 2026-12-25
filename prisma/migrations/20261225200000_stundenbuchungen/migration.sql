-- Ueberstunden und Minusstunden fuer Betriebe, bei denen der Dienstplan als geleistet gilt.
CREATE TABLE "balance_entries" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "minutes" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "AbsenceStatus" NOT NULL DEFAULT 'PENDING',
    "createdBy" TEXT NOT NULL,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "balance_entries_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "balance_entries_organizationId_status_idx" ON "balance_entries"("organizationId", "status");
CREATE INDEX "balance_entries_userId_date_idx" ON "balance_entries"("userId", "date");
ALTER TABLE "balance_entries" ADD CONSTRAINT "balance_entries_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "balance_entries" ADD CONSTRAINT "balance_entries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
