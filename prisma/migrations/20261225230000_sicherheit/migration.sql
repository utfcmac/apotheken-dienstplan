-- Einladungs- und Ruecksetzlinks nur noch als Pruefwert; offene Links bleiben gueltig.
UPDATE "organization_members" SET "activationToken" = encode(sha256("activationToken"::bytea), 'hex') WHERE "activationToken" IS NOT NULL;

ALTER TABLE "absences" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "messages" ADD COLUMN "senderDeleted" BOOLEAN NOT NULL DEFAULT false;

-- Personalnotizen gehoeren zu dem Betrieb, in dem Verfasser und Person gemeinsam Mitglied sind.
ALTER TABLE "employee_notes" ADD COLUMN "organizationId" TEXT;
UPDATE "employee_notes" n SET "organizationId" = COALESCE(
    (SELECT s."organizationId" FROM "organization_members" s JOIN "organization_members" a ON a."organizationId" = s."organizationId" WHERE s."userId" = n."subjectId" AND a."userId" = n."authorId" ORDER BY s."joinedAt" LIMIT 1),
    (SELECT s."organizationId" FROM "organization_members" s WHERE s."userId" = n."subjectId" ORDER BY s."joinedAt" LIMIT 1)
);
DELETE FROM "employee_notes" WHERE "organizationId" IS NULL;
ALTER TABLE "employee_notes" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "employee_notes" ADD CONSTRAINT "employee_notes_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "employee_notes_organizationId_subjectId_idx" ON "employee_notes"("organizationId", "subjectId");

-- Abmelden im Browser beendet die Anmeldung auch auf dem Server.
CREATE TABLE "revoked_logins" (
    "id" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "revoked_logins_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "revoked_logins_expiresAt_idx" ON "revoked_logins"("expiresAt");

-- Wer Konten, Rollen und Rechte geaendert hat.
CREATE TABLE "audit_entries" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "subject" TEXT,
    "action" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "audit_entries_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "audit_entries_organizationId_createdAt_idx" ON "audit_entries"("organizationId", "createdAt");
ALTER TABLE "audit_entries" ADD CONSTRAINT "audit_entries_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
