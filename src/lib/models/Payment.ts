import { Schema, models, model, Types } from "mongoose";

const PaymentSchema = new Schema(
  {
    partyId: { type: Types.ObjectId, ref: "Party", required: true },
    /** pay = biz ödüyoruz, receive = tahsilat */
    direction: { type: String, enum: ["pay", "receive"], required: true },
    amount: { type: Number, required: true, min: 0 },
    method: { type: String, enum: ["cash", "bank"], default: "cash" },
    date: { type: Date, required: true },
    note: { type: String, default: "" },
    purchaseId: { type: Types.ObjectId, ref: "Purchase" },
    saleId: { type: Types.ObjectId, ref: "Sale" },
  },
  { timestamps: true }
);

PaymentSchema.index({ partyId: 1, date: -1 });

export const Payment = models.Payment || model("Payment", PaymentSchema);

const ExpenseSchema = new Schema(
  {
    kind: { type: String, enum: ["isletme", "urun"], default: "isletme" },
    category: { type: String, required: true },
    description: { type: String, default: "" },
    amountNet: { type: Number, required: true },
    vatRate: { type: Number, enum: [0, 0.13, 0.24], default: 0 },
    date: { type: Date, required: true },
    method: { type: String, enum: ["cash", "bank"], default: "cash" },
    partyId: { type: Types.ObjectId, ref: "Party" },
  },
  { timestamps: true }
);

ExpenseSchema.index({ date: -1 });

export const Expense = models.Expense || model("Expense", ExpenseSchema);
