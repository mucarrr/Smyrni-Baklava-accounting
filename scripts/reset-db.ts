import "dotenv/config";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

/**
 * Tüm koleksiyonları siler, sonra login kullanıcısını yeniden oluşturur.
 * Kullanım: ALLOW_DB_RESET=yes npm run reset:db
 */
async function main() {
  if (process.env.ALLOW_DB_RESET !== "yes") {
    throw new Error(
      "Güvenlik: reset:db çalıştırmak için ALLOW_DB_RESET=yes gerekir"
    );
  }

  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI yok (.env.local)");

  const isLocal =
    /localhost|127\.0\.0\.1/i.test(uri) ||
    process.env.ALLOW_DB_RESET_REMOTE === "yes";
  if (!isLocal) {
    throw new Error(
      "Güvenlik: uzak/prod URI için ALLOW_DB_RESET_REMOTE=yes de gerekir"
    );
  }

  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  if (!db) throw new Error("DB bağlantısı yok");

  const collections = await db.listCollections().toArray();
  console.log(`Silinecek koleksiyon: ${collections.length}`);

  for (const c of collections) {
    await db.dropCollection(c.name);
    console.log(`  drop: ${c.name}`);
  }

  const email = (
    process.env.SEED_EMAIL ?? "muhasebe@symrni.local"
  ).toLowerCase();
  const password = process.env.SEED_PASSWORD;
  if (!password) {
    throw new Error("SEED_PASSWORD zorunlu (varsayılan şifre yok)");
  }
  const name = process.env.SEED_NAME ?? "Muhasebe";

  const UserSchema = new mongoose.Schema({
    name: String,
    email: { type: String, unique: true },
    passwordHash: String,
    role: { type: String, default: "muhasebe" },
  });
  const User = mongoose.models.User || mongoose.model("User", UserSchema);

  const hash = await bcrypt.hash(password, 10);
  await User.create({
    name,
    email,
    passwordHash: hash,
    role: "admin",
  });

  console.log(`\nDB sıfırlandı. Login: ${email}`);
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
