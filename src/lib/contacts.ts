/** Kontaktangaben und Links zum Anrufen und Schreiben - gemeinsam fuer Server und Oberflaeche. */
import { z } from "zod";

export const MAX_CONTACTS = 20;
export const contactSchema = z.strictObject({
  label: z.string().trim().min(1).max(50),
  value: z.string().trim().min(1).max(200),
  note: z.string().trim().max(200).optional().transform((v) => v || null),
});

/** Was die Ersatzsuche von einer Person kennt. */
export type CallContact = { firstName: string; mobile: string | null; phone: string | null };

/** Ziffern einer Telefonnummer, sonst null: "0170 123 (abends)" laesst sich nicht waehlen. */
function digitsOf(value: string): string | null {
  const text = value.trim();
  if (!/^\+?[\d\s()/.–-]+$/.test(text)) return null;
  const international = /^(\+|00)/.test(text), digits = (international ? text.replace("(0)", "") : text).replace(/\D/g, "");
  return digits.length >= 5 ? digits : null;
}

/** Nummer mit Laendervorwahl ohne "+", wie WhatsApp sie braucht. Nummern mit fuehrender 0 gelten als deutsche. */
export function internationalNumber(value: string | null): string | null {
  const digits = value && digitsOf(value);
  if (!digits) return null;
  let number: string;
  if (value.trim().startsWith("+")) number = digits;
  else if (digits.startsWith("00")) number = digits.slice(2);
  else if (digits.startsWith("0")) number = "49" + digits.slice(1);
  else return null;
  // "+49 0170 …" ist ein haeufiger Schreibfehler.
  number = number.replace(/^490+/, "49");
  return /^[1-9]\d{7,14}$/.test(number) ? number : null;
}

export function telHref(value: string | null): string | null {
  const international = internationalNumber(value), digits = value && digitsOf(value);
  return international ? "tel:+" + international : digits ? "tel:" + digits : null;
}

/** Nummer fuer Nachrichten: das Handy, sonst eine deutsche Mobilnummer unter "Telefon". */
export function messageNumber(contact: CallContact): string | null {
  const phone = internationalNumber(contact.phone);
  return internationalNumber(contact.mobile) ?? (phone && /^491[5-7]/.test(phone) ? phone : null);
}
export const whatsappHref = (number: string, text: string) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
/** "?&body=" verstehen Android und iPhone. */
export const smsHref = (number: string, text: string) => `sms:+${number}?&body=${encodeURIComponent(text)}`;

const shiftLines = (shifts: string[]) => shifts.join("\n").replaceAll("–", "-").replaceAll(" · ", ", ");
const closing = (sender: string) => `Viele Grüße${sender ? ", " + sender : ""}`;
/** Anfrage zum Einspringen. Nennt nie, wer ausfaellt oder warum. Ohne "–" und "·", sonst braucht der Text als SMS mehr als doppelt so viele Teile. */
export const stepInText = (firstName: string, shifts: string[], sender: string) =>
  `Hallo ${firstName}, kannst du einspringen?\n\n${shiftLines(shifts)}\n\nBitte gib mir kurz Bescheid. ${closing(sender)}`;
/** Fuer Personen, die zur selben Zeit schon arbeiten: fragt nach einem Tausch, nicht nach einer Zusage. */
export const swapText = (firstName: string, shift: string, sender: string) =>
  `Hallo ${firstName}, wir suchen noch jemanden für diese Schicht:\n\n${shiftLines([shift])}\n\nDu bist zu der Zeit schon eingeteilt. Könnten wir etwas tauschen? Melde dich gern kurz. ${closing(sender)}`;
