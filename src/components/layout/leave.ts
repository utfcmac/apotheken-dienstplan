import { signOut } from "next-auth/react";

/** Abmelden. Dieser Browser bekommt danach auch keine Benachrichtigungen der Person mehr. */
export async function leave() {
  try {
    const subscription = await (await navigator.serviceWorker?.getRegistration("/"))?.pushManager.getSubscription();
    if (subscription) {
      await fetch("/api/me/notifications", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) });
      await subscription.unsubscribe();
    }
  } catch { /* Abmelden geht vor. */ }
  await signOut({ callbackUrl: "/login" });
}
