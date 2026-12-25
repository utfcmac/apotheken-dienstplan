import { api } from "@/lib/api";
import { bearerToken, endAppSession } from "@/lib/app-session";

/** Abmelden auf dem Handy. */
export async function DELETE(request: Request) {
  return api(async () => {
    const token = bearerToken(request.headers.get("authorization"));
    if (token) await endAppSession(token);
    return { success: true };
  });
}
