import { z } from "zod";
import { api, ApiError, body } from "@/lib/api";
import { createAppSession } from "@/lib/app-session";
import { verifyLogin } from "@/lib/login";
import { isLoginBlocked } from "@/lib/login-throttle";

/** Anmeldung der Handy-App. Der Schluessel wird nur hier einmal ausgegeben. */
export async function POST(request: Request) {
  return api(async () => {
    const data = await body(request, z.object({ email: z.email("E-Mail-Adresse prüfen."), password: z.string().min(1).max(128), device: z.string().trim().max(80).default("") }));
    const user = await verifyLogin(data.email, data.password);
    if (!user) {
      if (isLoginBlocked(data.email)) throw new ApiError("Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.", 429);
      throw new ApiError("E-Mail oder Passwort stimmt nicht.", 401);
    }
    return { token: await createAppSession(user, data.device) };
  });
}
