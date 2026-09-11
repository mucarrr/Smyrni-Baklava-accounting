import { Schema, models, model } from "mongoose";

export const PARTY_TYPES = [
  "supplier",
  "store",
  "wholesale",
  "staff",
] as const;

const PartySchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: PARTY_TYPES, required: true },
    /** Şube kısa kodu vb. */
    code: { type: String, default: "" },
    notes: { type: String, default: "" },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

PartySchema.index({ type: 1, active: 1 });
PartySchema.index({ name: 1 });

export const Party = models.Party || model("Party", PartySchema);
