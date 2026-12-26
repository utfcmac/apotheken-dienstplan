"use client";

import { MessageCircle, MessageSquare, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { messageNumber, smsHref, telHref, whatsappHref, type CallContact } from "@/lib/contacts";

/** Anrufen und Schreiben in der Ersatzsuche. Es öffnet sich nur die jeweilige App; abgeschickt wird dort von Hand. */
export function ContactLinks({ name, contact, text }: { name: string; contact: CallContact | null; text: string }) {
  if (!contact) return null;
  const numbers = [["Handy", contact.mobile], ["Telefon", contact.phone]].filter((n): n is [string, string] => !!n[1]);
  if (!numbers.length) return null;
  const number = messageNumber(contact);
  return (
    <div className="flex basis-full flex-wrap items-center gap-2 pl-7">
      {numbers.map(([label, value]) => {
        const href = telHref(value);
        return href
          ? <Button key={label} asChild size="sm" variant="outline"><a href={href} title={label} aria-label={`${name} anrufen, ${label} ${value}`} className="tabular"><Phone className="size-3.5" />{value}</a></Button>
          : <span key={label} className="text-[13px] text-muted-foreground">{label}: {value}</span>;
      })}
      {number && (
        <>
          <Button asChild size="sm" variant="outline"><a href={whatsappHref(number, text)} target="_blank" rel="noopener noreferrer" title="Öffnet WhatsApp mit einem fertigen Text" aria-label={`${name} per WhatsApp schreiben`}><MessageCircle className="size-3.5" />WhatsApp</a></Button>
          <Button asChild size="sm" variant="ghost"><a href={smsHref(number, text)} title="Öffnet die SMS-App mit einem fertigen Text" aria-label={`${name} eine SMS schreiben`}><MessageSquare className="size-3.5" />SMS</a></Button>
        </>
      )}
    </div>
  );
}

/** Steht unter der Liste, wenn bei jemandem kein Anruf angeboten wird. Sagt bewusst nicht, welcher der beiden Gründe gilt. */
export function NoNumberHint({ people, ownId }: { people: { userId: string; contact: CallContact | null }[]; ownId?: string }) {
  if (people.every((p) => p.userId === ownId || p.contact?.mobile || p.contact?.phone)) return null;
  return <p className="text-[12.5px] text-muted-foreground">Ohne Telefonknopf ist keine Nummer eingetragen, oder du darfst das Personalprofil nicht ansehen.</p>;
}
