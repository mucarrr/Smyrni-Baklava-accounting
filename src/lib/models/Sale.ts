import { Schema, models, model, Types } from "mongoose";

const SaleLineSchema = new Schema(
  {
    productId: {
      type: Types.ObjectId,
      ref: "Product",
      required: true,
    },
    qty: { type: Number, required: true, min: 0 },
    /** Satış birim fiyatı (EUR, KDV hariç / net); boşsa ürün defaultSalePrice */
    unitPrice: { type: Number, required: true, min: 0 },
    /** Satır KDV oranı (ürününden kopyalanır) */
    vatRate: { type: Number, enum: [0, 0.13, 0.24], default: 0.13 },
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
    lines: { type: [SaleLineSchema], default: [] },
    /** Brüt ciro (faturalıysa KDV dahil; faturasızda net = brüt) */
    totalRevenue: { type: Number, default: 0 },
    /** Net ciro (KDV hariç) */
    totalNet: { type: Number, default: 0 },
    totalCogs: { type: Number, default: 0 },
    /** true = faturalı (ürün KDV’si uygulanır); false = faturasız, KDV yok */
    invoiced: { type: Boolean, default: true },
    /**
     * Açılış alacağı: ciro/kar-zarara girmez, müşteri borcu + tahsilat için kullanılır
     */
    isOpening: { type: Boolean, default: false, index: true },
    /**
     * Kendi şubeye iç sevkiyat (özel fiyat).
     * totalRevenue/transferGross = şube borcu; dükkân cirosu girdikçe paidAmount düşer.
     */
    isInternalTransfer: { type: Boolean, default: false, index: true },
    /** İç transfer özel fiyat net (şube maliyeti) */
    transferNet: { type: Number, default: 0 },
    /** İç transfer özel fiyat brüt */
    transferGross: { type: Number, default: 0 },
    /** Tahsilat — ciro / transfer toplamı üzerinden */
    paidAmount: { type: Number, default: 0 },
    note: { type: String, default: "" },
    /** myDATA MARK — aynı fatura iki kez girmesin */
    mydataMark: { type: String, default: "" },
    mydataUid: { type: String, default: "" },
  },
  { timestamps: true }
);

SaleSchema.index({ partyId: 1, date: -1 });
SaleSchema.index(
  { mydataMark: 1 },
  {
    unique: true,
    partialFilterExpression: { mydataMark: { $type: "string", $gt: "" } },
  }
);

if (process.env.NODE_ENV === "development" && models.Sale) {
  delete models.Sale;
}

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
