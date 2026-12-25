import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { db } from "@/lib/db";
import { z } from "zod";
import { verifyLogin } from "@/lib/login";
import { revokeLogin } from "@/lib/access-end";
import { addressOf } from "@/lib/client-address";

const MAX_AGE = 30 * 24 * 60 * 60;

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
        const user = parsed.success ? await verifyLogin(parsed.data.email, parsed.data.password, addressOf(request)) : null;
        return user && { id: user.id, email: user.email, name: `${user.firstName} ${user.lastName}`, sessionVersion: user.sessionVersion };
      },
    }),
  ],
  events: {
    // Sonst gaelte eine kopierte Anmeldung nach dem Abmelden weiter.
    async signOut(message) {
      const token = "token" in message ? message.token : null;
      if (typeof token?.login === "string") await revokeLogin(token.login, new Date(Date.now() + MAX_AGE * 1000));
    },
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.login = crypto.randomUUID();
        token.sv = (user as { sessionVersion?: number }).sessionVersion ?? 0;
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
