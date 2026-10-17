import "dotenv/config";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI yok");

  const email = (process.env.SEED_EMAIL ?? "muhasebe@symrni.local").toLowerCase();
  const password = process.env.SEED_PASSWORD;
  if (!password) {
    throw new Error("SEED_PASSWORD zorunlu (varsayılan şifre yok)");
  }
  const name = process.env.SEED_NAME ?? "Muhasebe";

  await mongoose.connect(uri);

  const UserSchema = new mongoose.Schema({
    name: String,
    email: { type: String, unique: true },
    passwordHash: String,
    role: { type: String, default: "muhasebe" },
  });
  const User = mongoose.models.User || mongoose.model("User", UserSchema);

  const hash = await bcrypt.hash(password, 10);
  await User.findOneAndUpdate(
    { email },
    { name, email, passwordHash: hash, role: "admin" },
    { upsert: true, new: true }
  );

  console.log(`Kullanıcı hazır: ${email}`);
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
