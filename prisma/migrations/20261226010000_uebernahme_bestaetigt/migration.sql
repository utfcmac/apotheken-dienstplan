-- Wer eine Schicht selbst angefragt hat, muss sie nach der Genehmigung nicht noch einmal bestaetigen,
-- solange Zeit und Ort gleich geblieben sind. Bei schon offenen Antraegen ist das nicht bekannt: dort weiter bestaetigen.
ALTER TABLE "mod_requests" ADD COLUMN "agreed" BOOLEAN NOT NULL DEFAULT false;
