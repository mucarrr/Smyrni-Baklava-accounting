import { Schema, models, model, Types } from "mongoose";

const SaleLineSchema = new Schema(
  {
    productId: {
      type: Types.ObjectId,
      ref: "Product",
      required: true,
    },
    qty: { type: Number, required: true, min: 0 },
    /** Satış birim fiyatı (EUR); boşsa ürün defaultSalePrice */
    unitPrice: { type: Number, required: true, min: 0 },
    /** Son alım fiyatı × reçete ile hesaplanan birim maliyet */
    unitCost: { type: Number, default: 0 },
  },
  { _id: false }
);

/** Günlük şube / toptan sevkiyat (tepsi girişi) */
const SaleSchema = new Schema(
  {
    partyId: { type: Types.ObjectId, ref: "Party", required: true },
    date: { type: Date, required: true, index: true },
    lines: { type: [SaleLineSchema], required: true },
    totalRevenue: { type: Number, default: 0 },
    totalCogs: { type: Number, default: 0 },
    paidAmount: { type: Number, default: 0 },
    note: { type: String, default: "" },
  },
  { timestamps: true }
);

SaleSchema.index({ partyId: 1, date: -1 });

export const Sale = models.Sale || model("Sale", SaleSchema);

const PriceListSchema = new Schema(
  {
    partyId: { type: Types.ObjectId, ref: "Party", required: true },
    productId: { type: Types.ObjectId, ref: "Product", required: true },
    unitPrice: { type: Number, required: true, min: 0 },
  },
  { timestamps: true }
);

PriceListSchema.index({ partyId: 1, productId: 1 }, { unique: true });

export const PriceList = models.PriceList || model("PriceList", PriceListSchema);
