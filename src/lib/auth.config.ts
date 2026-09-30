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
      if (auth?.user) return true;
      // fetch API'leri HTML redirect yerine JSON 401 alsın
      if (pathname.startsWith("/api/")) {
        return Response.json({ error: "Yetkisiz" }, { status: 401 });
      }
      return false;
    },
    async jwt({ token, user }) {
      if (user) {
        token.role = (user as { role?: string }).role;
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
