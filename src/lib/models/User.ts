import { Schema, models, model } from "mongoose";

const UserSchema = new Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ["admin", "muhasebe", "viewer"],
      default: "muhasebe",
    },
  },
  { timestamps: true }
);

export type UserDoc = {
  _id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: "admin" | "muhasebe" | "viewer";
};

export const User = models.User || model("User", UserSchema);
