"use client";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Druckt den Plan im Querformat; "Als PDF speichern" bietet der Druckdialog des Browsers. */
export function PrintButton({ disabled, title }: { disabled?: boolean; title?: string }) {
  return <Button variant="outline" size="sm" className="gap-1.5" disabled={disabled} title={title} onClick={() => window.print()}><Printer className="size-3.5" />Drucken / PDF</Button>;
}
