-- Einsatz ausserhalb der eingetragenen Verfuegbarkeit, nach Zusage der Person.
ALTER TABLE "bookings" ADD COLUMN "stepsIn" BOOLEAN NOT NULL DEFAULT false;
