import "dotenv/config";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

/**
 * Tüm koleksiyonları siler, sonra login kullanıcısını yeniden oluşturur.
 * Kullanım: npm run reset:db
 */
async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI yok (.env.local)");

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
  const password = process.env.SEED_PASSWORD ?? "degistir";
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
