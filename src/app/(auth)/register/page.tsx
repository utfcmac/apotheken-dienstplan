import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { registrationState } from "@/lib/security";
import { RegisterForm } from "./register-form";

export const metadata = { title: "Betrieb einrichten" };

export default async function RegisterPage() {
  const { open, needsCode } = await registrationState();
  if (open) return <RegisterForm needsCode={needsCode} />;
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center"><CardTitle className="text-2xl font-bold">Schon eingerichtet</CardTitle></CardHeader>
        <CardContent className="space-y-4 text-center text-sm text-muted-foreground">
          <p>Neue Konten legt die Administration an. Von ihr bekommst du einen persönlichen Einladungslink.</p>
          <Link href="/login" className="text-primary hover:underline">Zur Anmeldung</Link>
        </CardContent>
      </Card>
    </div>
  );
}
