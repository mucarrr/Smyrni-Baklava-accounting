import { Schema, models, model, Types } from "mongoose";

const PurchaseLineSchema = new Schema(
  {
    materialId: {
      type: Types.ObjectId,
      ref: "Material",
      required: true,
    },
    qty: { type: Number, required: true, min: 0 },
    unitPriceNet: { type: Number, required: true, min: 0 },
    vatRate: { type: Number, enum: [0, 0.13, 0.24], default: 0.13 },
  },
  { _id: false }
);

const PurchaseSchema = new Schema(
  {
    partyId: { type: Types.ObjectId, ref: "Party", required: true },
    date: { type: Date, required: true },
    invoiceNo: { type: String, default: "" },
    lines: { type: [PurchaseLineSchema], required: true },
    totalNet: { type: Number, default: 0 },
    totalVat: { type: Number, default: 0 },
    totalGross: { type: Number, default: 0 },
    paidAmount: { type: Number, default: 0 },
    note: { type: String, default: "" },
  },
  { timestamps: true }
);

PurchaseSchema.index({ partyId: 1, date: -1 });

export const Purchase = models.Purchase || model("Purchase", PurchaseSchema);
