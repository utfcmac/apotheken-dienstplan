import { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      /** Muss zur Version in der Datenbank passen, sonst gilt die Anmeldung nicht mehr. */
      sessionVersion: number;
    } & DefaultSession["user"];
  }
}
