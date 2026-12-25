-- Push fuer die Handy-App: Adresse des Handys bei Firebase und Schluessel fuer den Inhalt.
ALTER TABLE "app_sessions" ADD COLUMN "pushToken" TEXT;
ALTER TABLE "app_sessions" ADD COLUMN "pushKey" TEXT;
CREATE UNIQUE INDEX "app_sessions_pushToken_key" ON "app_sessions"("pushToken");
