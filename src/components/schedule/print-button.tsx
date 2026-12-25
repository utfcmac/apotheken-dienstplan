"use client";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Druckt den Plan im Querformat; "Als PDF speichern" bietet der Druckdialog des Browsers. */
export function PrintButton() {
  return <Button variant="outline" size="sm" className="gap-1.5" onClick={() => window.print()}><Printer className="size-3.5" />Drucken / PDF</Button>;
}
