import mongoose from "mongoose";
import "@/lib/models/register";

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  recurringReady?: boolean;
}

declare global {
  var mongooseCache: MongooseCache | undefined;
}

const cache: MongooseCache = global.mongooseCache ?? {
  conn: null,
  promise: null,
};

global.mongooseCache = cache;

export async function connectDb() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI tanımlı değil (.env.local)");
  }

  if (cache.conn) return cache.conn;

  if (!cache.promise) {
    cache.promise = mongoose.connect(uri, { bufferCommands: false });
  }

  cache.conn = await cache.promise;

  // Düzenli gider çiftlerini temizle + unique (recurringKey, recurringMonth) index
  if (!cache.recurringReady) {
    try {
      const { ensureRecurringExpenseConstraints } = await import(
        "@/lib/expenses-recurring"
      );
      await ensureRecurringExpenseConstraints();
      cache.recurringReady = true;
    } catch (err) {
      console.error("recurring constraints", err);
    }
  }

  return cache.conn;
}
