import type { NextAuthConfig } from "next-auth";

export const authConfig = {
  providers: [],
  pages: { signIn: "/giris" },
  session: { strategy: "jwt" },
  trustHost: true,
  callbacks: {
    authorized({ auth, request }) {
      const { pathname } = request.nextUrl;
      if (pathname.startsWith("/giris") || pathname.startsWith("/api/auth")) {
        return true;
      }
      if (auth?.user) {
        const role = auth.user.role;
        const method = request.method.toUpperCase();
        const write =
          method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
        if (
          role === "viewer" &&
          write &&
          pathname.startsWith("/api/")
        ) {
          return Response.json(
            { error: "Bu hesap yalnızca görüntüleyebilir" },
            { status: 403 }
          );
        }
        return true;
      }
      // fetch API'leri HTML redirect yerine JSON 401 alsın
      if (pathname.startsWith("/api/")) {
        return Response.json({ error: "Yetkisiz" }, { status: 401 });
      }
      return false;
    },
    // Rol yenileme Node tarafında (auth.ts) — Edge middleware DB’ye bağlanmaz
    async jwt({ token, user }) {
      if (user) {
        token.role = (user as { role?: string }).role;
        token.roleCheckedAt = Date.now();
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as { id?: string }).id = token.sub;
        (session.user as { role?: string }).role = token.role as string;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
