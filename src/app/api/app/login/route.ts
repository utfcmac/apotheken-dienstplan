import { z } from "zod";
import { api, ApiError, body } from "@/lib/api";
import { createAppSession } from "@/lib/app-session";
import { addressOf } from "@/lib/client-address";
import { verifyLogin } from "@/lib/login";
import { isBlocked, loginLimits } from "@/lib/login-throttle";

/** Anmeldung der Handy-App. Der Schluessel wird nur hier einmal ausgegeben. */
export async function POST(request: Request) {
  return api(async () => {
    const data = await body(request, z.object({ email: z.email("E-Mail-Adresse prüfen.").max(254), password: z.string().min(1).max(128), device: z.string().trim().max(80).default("") }));
    const address = addressOf(request), user = await verifyLogin(data.email, data.password, address);
    if (!user) {
      if (isBlocked(loginLimits(data.email, address))) throw new ApiError("Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.", 429);
      throw new ApiError("E-Mail oder Passwort stimmt nicht.", 401);
    }
    return { token: await createAppSession(user, data.device) };
  });
}
