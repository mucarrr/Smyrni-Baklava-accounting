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
    /** Son kullanma tarihi */
    expiryDate: { type: Date },
  },
  { _id: false }
);

const PurchaseSchema = new Schema(
  {
    partyId: { type: Types.ObjectId, ref: "Party", required: true },
    date: { type: Date, required: true },
    invoiceNo: { type: String, default: "" },
    lines: { type: [PurchaseLineSchema], default: [] },
    totalNet: { type: Number, default: 0 },
    totalVat: { type: Number, default: 0 },
    totalGross: { type: Number, default: 0 },
    paidAmount: { type: Number, default: 0 },
    /**
     * Açılış borcu: stoka girmez, kar-zarara yazılmaz;
     * tedarikçi borcu + ödeme için kullanılır
     */
    isOpening: { type: Boolean, default: false, index: true },
    note: { type: String, default: "" },
    /** myDATA MARK — aynı gelen fatura iki kez girmesin */
    mydataMark: { type: String, default: "" },
    mydataUid: { type: String, default: "" },
  },
  { timestamps: true }
);

PurchaseSchema.index({ partyId: 1, date: -1 });
PurchaseSchema.index({ date: -1 });
PurchaseSchema.index(
  { mydataMark: 1 },
  {
    unique: true,
    partialFilterExpression: { mydataMark: { $type: "string", $gt: "" } },
  }
);

if (process.env.NODE_ENV === "development" && models.Purchase) {
  delete models.Purchase;
}

export const Purchase = models.Purchase || model("Purchase", PurchaseSchema);
