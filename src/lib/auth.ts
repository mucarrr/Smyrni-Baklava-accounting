import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { connectDb } from "@/lib/mongodb";
import { User } from "@/lib/models/User";
import { authConfig } from "@/lib/auth.config";
import {
  LoginRateLimitedError,
  assertLoginAllowed,
  clearLoginFailures,
  clientIpFromRequest,
  loginAttemptKey,
  recordLoginFailure,
} from "@/lib/login-rate-limit";

class RateLimitedSignin extends CredentialsSignin {
  code = "rate_limited";
}

/** Timing oracle’ı azaltmak için (geçerli bcrypt hash, gerçek şifre değil) */
const DUMMY_PASSWORD_HASH =
  "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";

const ROLE_REFRESH_MS = 5 * 60 * 1000;

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        email: { label: "E-posta", type: "email" },
        password: { label: "Şifre", type: "password" },
      },
      async authorize(credentials, request) {
        const email = String(credentials?.email ?? "")
          .trim()
          .toLowerCase();
        const password = String(credentials?.password ?? "");
        if (!email || !password) return null;

        const key = loginAttemptKey(email, clientIpFromRequest(request));

        try {
          await assertLoginAllowed(key);
        } catch (e) {
          if (e instanceof LoginRateLimitedError) {
            throw new RateLimitedSignin();
          }
          throw e;
        }

        await connectDb();
        const user = await User.findOne({ email });
        if (!user) {
          await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
          await recordLoginFailure(key);
          return null;
        }

        const ok = await bcrypt.compare(password, user.passwordHash);
        if (!ok) {
          await recordLoginFailure(key);
          return null;
        }

        await clearLoginFailures(key);

        return {
          id: String(user._id),
          name: user.name,
          email: user.email,
          role: user.role,
        };
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    async jwt({ token, user }) {
      if (user) {
        token.role = (user as { role?: string }).role;
        token.roleCheckedAt = Date.now();
        return token;
      }

      const checkedAt =
        typeof token.roleCheckedAt === "number" ? token.roleCheckedAt : 0;
      if (Date.now() - checkedAt < ROLE_REFRESH_MS && token.role) {
        return token;
      }

      if (!token.sub) return token;

      try {
        await connectDb();
        const dbUser = await User.findById(token.sub).select("role").lean();
        if (!dbUser) {
          token.role = "viewer";
        } else {
          token.role = dbUser.role;
        }
        token.roleCheckedAt = Date.now();
      } catch {
        // DB geçici hata: mevcut rolü koru
      }
      return token;
    },
  },
});
