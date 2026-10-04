import "dotenv/config";
import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

const USERS = [
  { email: "osmanbey", name: "Osman Bey" },
  { email: "serhatbey", name: "Serhat Bey" },
  { email: "ismailbey", name: "İsmail Bey" },
  { email: "kenanbey", name: "Kenan Bey" },
];

function password() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = randomBytes(10);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI yok");

  await mongoose.connect(uri);
  const UserSchema = new mongoose.Schema({
    name: String,
    email: { type: String, unique: true },
    passwordHash: String,
    role: { type: String, default: "viewer" },
  });
  const User = mongoose.models.User || mongoose.model("User", UserSchema);

  const created: { email: string; password: string }[] = [];
  for (const row of USERS) {
    const plain = password();
    const passwordHash = await bcrypt.hash(plain, 10);
    await User.findOneAndUpdate(
      { email: row.email },
      {
        name: row.name,
        email: row.email,
        passwordHash,
        role: "viewer",
      },
      { upsert: true }
    );
    created.push({ email: row.email, password: plain });
  }

  for (const row of created) {
    console.log(`${row.email}\t${row.password}`);
  }
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
