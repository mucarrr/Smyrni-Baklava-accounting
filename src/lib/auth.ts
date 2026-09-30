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
});
