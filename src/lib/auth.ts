import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { db } from "@/lib/db";
import { z } from "zod";
import { verifyLogin } from "@/lib/login";
import { isLoginValid, revokeLogin } from "@/lib/access-end";
import { addressOf } from "@/lib/client-address";
import { ApiError } from "@/lib/errors";

const MAX_AGE = 30 * 24 * 60 * 60;

/** Kein falsches Passwort: Die Anmeldeseite soll das unterscheiden. */
class Overloaded extends CredentialsSignin { code = "ausgelastet"; }

const loginSchema = z.object({
  email: z.string().max(254).email(),
  password: z.string().min(1).max(128),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(db),
  session: { strategy: "jwt", maxAge: MAX_AGE },
  pages: {
    signIn: "/login",
  },
  providers: [
    Credentials({
      async authorize(credentials, request) {
        const parsed = loginSchema.safeParse(credentials);
        const user = parsed.success ? await verifyLogin(parsed.data.email, parsed.data.password, addressOf(request)).catch((error) => { throw error instanceof ApiError ? new Overloaded() : error; }) : null;
        return user && { id: user.id, email: user.email, name: `${user.firstName} ${user.lastName}`, sessionVersion: user.sessionVersion };
      },
    }),
  ],
  events: {
    // Sonst gaelte eine kopierte Anmeldung nach dem Abmelden weiter. Die Sperre ueberdauert jede Kopie um einen Tag.
    async signOut(message) {
      const token = "token" in message ? message.token : null;
      if (typeof token?.login === "string") await revokeLogin(token.login, new Date(Date.now() + (MAX_AGE + 86400) * 1000));
    },
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.login = crypto.randomUUID();
        token.sv = (user as { sessionVersion?: number }).sessionVersion ?? 0;
      } else if (!await isLoginValid(token.login as string | undefined)) {
        // Abgemeldet: nicht verlaengern, sonst ueberdauert eine Kopie die Sperre.
        return null;
      }
      return token;
    },
    async session({ session, token }) {
      if (token.id) {
        session.user.id = token.id as string;
        session.user.loginId = token.login as string | undefined;
        session.user.sessionVersion = (token.sv as number | undefined) ?? 0;
      }
      return session;
    },
  },
});
