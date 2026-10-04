import { auth } from "@/lib/auth";
import { AppShell } from "@/components/layout/AppShell";
import { redirect } from "next/navigation";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  if (!session?.user) redirect("/giris");

  return (
    <AppShell
      userName={session.user.name}
      readOnly={session.user.role === "viewer"}
    >
      {children}
    </AppShell>
  );
}
