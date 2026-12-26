"use client";

import { MessageCircle, MessageSquare, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { messageNumber, smsHref, telHref, whatsappHref, type CallContact } from "@/lib/contacts";

/** Anrufen und Schreiben in der Ersatzsuche. Es öffnet sich nur die jeweilige App; abgeschickt wird dort von Hand. Ohne Nummer steht hier nichts. */
export function ContactLinks({ name, contact, text, className }: { name: string; contact: CallContact | null; text: string; className?: string }) {
  if (!contact) return null;
  const numbers = [["Handy", contact.mobile], ["Telefon", contact.phone]].filter((n): n is [string, string] => !!n[1]);
  if (!numbers.length) return null;
  const number = messageNumber(contact);
  return (
    <div className={cn("flex basis-full flex-wrap items-center gap-2", className)}>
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
