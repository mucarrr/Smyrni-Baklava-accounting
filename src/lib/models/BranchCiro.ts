import { Schema, models, model, Types } from "mongoose";

/** Kendi şube (owned) günlük dükkân cirosu — nakit + banka → kasa + transfer alacağı düşümü */
const BranchCiroSchema = new Schema(
  {
    partyId: { type: Types.ObjectId, ref: "Party", required: true, index: true },
    date: { type: Date, required: true, index: true },
    cashAmount: { type: Number, default: 0, min: 0 },
    bankAmount: { type: Number, default: 0, min: 0 },
    note: { type: String, default: "" },
    cashPaymentId: { type: Types.ObjectId, ref: "Payment" },
    bankPaymentId: { type: Types.ObjectId, ref: "Payment" },
    /** Ciro ile düşülen transfer alacakları (silince geri alınır) */
    appliedAllocations: [
      {
        saleId: { type: Types.ObjectId, ref: "Sale", required: true },
        amount: { type: Number, required: true, min: 0 },
        _id: false,
      },
    ],
    creditAdded: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

BranchCiroSchema.index({ partyId: 1, date: -1 });

if (process.env.NODE_ENV === "development" && models.BranchCiro) {
  delete models.BranchCiro;
}

export const BranchCiro =
  models.BranchCiro || model("BranchCiro", BranchCiroSchema);
