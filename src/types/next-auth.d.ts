import { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      /** Muss zur Version in der Datenbank passen, sonst gilt die Anmeldung nicht mehr. */
      sessionVersion: number;
      /** Kennung dieser Browser-Anmeldung, damit Abmelden sie beenden kann. */
      loginId?: string;
    } & DefaultSession["user"];
  }
}
