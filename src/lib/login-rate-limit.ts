import { Schema, models, model } from "mongoose";
import { connectDb } from "@/lib/mongodb";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

const LoginAttemptSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    count: { type: Number, default: 0 },
    windowStart: { type: Date, default: Date.now },
    lockedUntil: { type: Date },
  },
  { timestamps: true }
);

const LoginAttempt =
  models.LoginAttempt || model("LoginAttempt", LoginAttemptSchema);

export class LoginRateLimitedError extends Error {
  constructor(public retryAfterSec: number) {
    super("RATE_LIMITED");
    this.name = "LoginRateLimitedError";
  }
}

/**
 * Trusted client IP.
 * Vercel: x-vercel-forwarded-for / x-real-ip (spoof edilemez).
 * X-Forwarded-For ilk hop’u client tarafından enjekte edilebilir — kullanma.
 */
export function clientIpFromRequest(request?: Request): string {
  if (!request) return "unknown";
  const vercel = request.headers.get("x-vercel-forwarded-for")?.trim();
  if (vercel) return vercel.split(",")[0]?.trim() || "unknown";
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  // Yerel / tek hop proxy: XFF yoksa unknown — spoof’lu XFF’e güvenme
  return "unknown";
}

export function loginAttemptKey(email: string, ip: string): string {
  return `${ip}|${email.toLowerCase()}`;
}

export async function assertLoginAllowed(key: string): Promise<void> {
  await connectDb();
  const doc = await LoginAttempt.findOne({ key }).lean();
  if (!doc?.lockedUntil) return;

  const lockedUntil = new Date(doc.lockedUntil).getTime();
  const now = Date.now();
  if (lockedUntil > now) {
    throw new LoginRateLimitedError(Math.ceil((lockedUntil - now) / 1000));
  }
}

export async function recordLoginFailure(key: string): Promise<void> {
  await connectDb();
  const now = new Date();
  const doc = await LoginAttempt.findOne({ key });

  if (!doc) {
    await LoginAttempt.create({
      key,
      count: 1,
      windowStart: now,
    });
    return;
  }

  const windowStart = new Date(doc.windowStart).getTime();
  const lockExpired =
    !doc.lockedUntil || new Date(doc.lockedUntil).getTime() <= Date.now();
  const windowExpired = Date.now() - windowStart > WINDOW_MS;

  if (windowExpired || (doc.lockedUntil && lockExpired)) {
    doc.count = 1;
    doc.windowStart = now;
    doc.lockedUntil = undefined;
    await doc.save();
    return;
  }

  doc.count = (doc.count ?? 0) + 1;
  if (doc.count >= MAX_ATTEMPTS) {
    doc.lockedUntil = new Date(Date.now() + WINDOW_MS);
  }
  await doc.save();
}

export async function clearLoginFailures(key: string): Promise<void> {
  await connectDb();
  await LoginAttempt.deleteOne({ key });
}
