import { auth } from "@/lib/auth";
import { NextResponse } from "next/server";

export async function requireSession() {
  const session = await auth();
  if (!session?.user) {
    return { session: null, error: NextResponse.json({ error: "Yetkisiz" }, { status: 401 }) };
  }
  return { session, error: null };
}

/** Middleware’e ek katman: viewer yazma engeli (JWT stale olsa bile) */
export async function requireWriteSession() {
  const { session, error } = await requireSession();
  if (error) return { session: null, error };
  if (session.user?.role === "viewer") {
    return {
      session: null,
      error: NextResponse.json(
        { error: "Bu hesap yalnızca görüntüleyebilir" },
        { status: 403 }
      ),
    };
  }
  return { session, error: null };
}
