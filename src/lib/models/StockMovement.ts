import { Schema, models, model, Types } from "mongoose";

export const STOCK_TYPES = [
  "opening",
  "purchase",
  "consume",
  "adjust",
] as const;

const StockMovementSchema = new Schema(
  {
    materialId: {
      type: Types.ObjectId,
      ref: "Material",
      required: true,
      index: true,
    },
    type: { type: String, enum: STOCK_TYPES, required: true },
    /** Pozitif = giriş, negatif = çıkış */
    qty: { type: Number, required: true },
    /** KDV hariç birim (EUR). Alımda son alım fiyatına yazılır. */
    unitPrice: { type: Number, default: 0 },
    vatRate: { type: Number, enum: [0, 0.13, 0.24], default: 0.13 },
    date: { type: Date, required: true, index: true },
    note: { type: String, default: "" },
    /** Giriş anındaki ürün kodu (snapshot) */
    code: { type: String, default: "" },
    /** Son kullanma tarihi */
    expiryDate: { type: Date },
    /** consume → hangi açılış/giriş satırından düşüldü */
    sourceMovementId: {
      type: Types.ObjectId,
      ref: "StockMovement",
      index: true,
    },
    partyId: { type: Types.ObjectId, ref: "Party" },
    purchaseId: { type: Types.ObjectId, ref: "Purchase" },
    saleId: { type: Types.ObjectId, ref: "Sale" },
  },
  { timestamps: true }
);

StockMovementSchema.index({ saleId: 1 });
StockMovementSchema.index({ purchaseId: 1 });
StockMovementSchema.index({ type: 1, date: -1 });

if (process.env.NODE_ENV === "development" && models.StockMovement) {
  delete models.StockMovement;
}
export const StockMovement =
  models.StockMovement || model("StockMovement", StockMovementSchema);
