"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { MessageDetail } from "@/components/portal/message-detail";
import { MessageList } from "@/components/portal/message-list";

function Ordner() {
  return useSearchParams().get("id") ? <MessageDetail folder="trash" /> : <MessageList folder="trash" />;
}

export default function Page() {
  return (
    <Suspense fallback={<div className="h-32 animate-pulse rounded bg-muted" />}>
      <Ordner />
    </Suspense>
  );
}
