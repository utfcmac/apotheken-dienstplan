import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { getCurrentMember } from "./auth-helpers";
import { db } from "./db";
import { ApiError } from "./errors";
import { validationText } from "./validation";

export { ApiError };
export async function requireMember() {
  const member = await getCurrentMember();
  if (!member) throw new ApiError("Bitte erneut anmelden.", 401);
  return member;
}
export async function body<T extends z.ZodType>(request: Request, schema: T): Promise<z.output<T>> {
  let input: unknown;
  try { input = await request.json(); } catch { throw new ApiError("Ungültige Anfrage."); }
  return schema.parse(input);
}
export async function api(work: () => Promise<unknown>) {
  try {
    const result = await work();
    return result instanceof Response ? result : NextResponse.json(result);
  } catch (error) {
    if (error instanceof ApiError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof z.ZodError) return NextResponse.json({ error: validationText(error) }, { status: 400 });
    if (isWriteConflict(error) || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) return NextResponse.json({ error: "Der Eintrag wurde inzwischen geändert oder existiert bereits. Bitte neu laden." }, { status: 409 });
    console.error("API error", error);
    return NextResponse.json({ error: "Speichern oder Laden fehlgeschlagen. Bitte erneut versuchen." }, { status: 500 });
  }
}
/** Zwei gleichzeitige Aenderungen kamen sich in die Quere. Beim Abschluss meldet es der Datenbanktreiber selbst, sonst Prisma. */
function isWriteConflict(error: unknown): boolean {
  return (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") || (error instanceof Error && error.name === "DriverAdapterError" && error.message === "TransactionWriteConflict");
}
/**
 * Pruefen und Speichern als ein Schritt. PostgreSQL bricht dabei vorsorglich
 * auch Aenderungen ab, die sich nur zeitlich ueberschneiden; ein neuer Anlauf
 * prueft dann alles noch einmal am aktuellen Stand. work darf deshalb nur
 * ueber tx schreiben.
 */
export async function serial<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000 });
    } catch (error) {
      if (attempt === 6 || !isWriteConflict(error)) throw error;
      await new Promise((done) => setTimeout(done, Math.random() * 100 * attempt));
    }
  }
}
export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Zeit bitte als HH:mm eingeben.");
