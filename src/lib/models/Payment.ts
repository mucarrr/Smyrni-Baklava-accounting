import { Schema, models, model, Types } from "mongoose";

const PaymentSchema = new Schema(
  {
    partyId: { type: Types.ObjectId, ref: "Party" },
    /** pay = biz ödüyoruz, receive = tahsilat */
    direction: { type: String, enum: ["pay", "receive"], required: true },
    amount: { type: Number, required: true, min: 0 },
    method: { type: String, enum: ["cash", "bank"], default: "cash" },
    date: { type: Date, required: true },
    note: { type: String, default: "" },
    purchaseId: { type: Types.ObjectId, ref: "Purchase" },
    saleId: { type: Types.ObjectId, ref: "Sale" },
    expenseId: { type: Types.ObjectId, ref: "Expense", index: true },
    /** Personel maaşı doğmadan verilen avans; sonraki maaş borcundan düşülür */
    salaryAdvance: { type: Boolean, default: false },
    /**
     * Kasa açılış bakiyesi: gelir sayılmaz, nakit/banka bakiyesine girer
     */
    isOpening: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

PaymentSchema.index({ partyId: 1, date: -1 });
PaymentSchema.index({ date: -1 });
PaymentSchema.index({ saleId: 1 });
PaymentSchema.index({ purchaseId: 1 });

if (process.env.NODE_ENV === "development" && models.Payment) {
  delete models.Payment;
}

export const Payment = models.Payment || model("Payment", PaymentSchema);

export const EXPENSE_KINDS = ["isletme", "urun"] as const;
export const EXPENSE_METHODS = ["cash", "bank"] as const;
export const EXPENSE_CATEGORIES = [
  "kira",
  "maaş",
  "elektrik",
  "su",
  "doğalgaz",
  "internet",
  "telefon",
  "sigorta",
  "bakım",
  "temizlik",
  "muhasebe",
  "vergi",
  "demirbaş",
  "EXTRA",
  "EFKA",
  "diğer",
] as const;

const ExpenseSchema = new Schema(
  {
    kind: { type: String, enum: EXPENSE_KINDS, default: "isletme" },
    category: { type: String, required: true },
    description: { type: String, default: "" },
    amountNet: { type: Number, required: true },
    vatRate: { type: Number, enum: [0, 0.13, 0.24], default: 0 },
    date: { type: Date, required: true },
    /** Tercih edilen / planlanan ödeme yöntemi */
    method: { type: String, enum: EXPENSE_METHODS, default: "cash" },
    partyId: { type: Types.ObjectId, ref: "Party" },
    /** Kendi şube gideri (owned store) — şube K/Z */
    branchPartyId: { type: Types.ObjectId, ref: "Party", index: true },
    /** Ödenen brüt tutar (borç = KDV’li toplam − paidAmount) */
    paidAmount: { type: Number, default: 0, min: 0 },
    /** Aylık otomatik ekleme tekrarı engellemek için: recurring:{id} | salary:{partyId} */
    recurringKey: { type: String, default: "", index: true },
    /**
     * yyyy-MM — recurringKey ile birlikte unique (partial index ensureRecurringExpenseConstraints’ta).
     * Aynı ayda aynı şablon/maaş iki kez yazılamasın diye.
     */
    recurringMonth: { type: String, default: "", index: true },
    /**
     * Açılış gider borcu: kar-zarara yazılmaz, borç / ödeme için kullanılır
     */
    isOpening: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

ExpenseSchema.index({ date: -1 });
ExpenseSchema.index({ category: 1, date: -1 });
ExpenseSchema.index({ branchPartyId: 1, date: -1 });

if (process.env.NODE_ENV === "development" && models.Expense) {
  delete models.Expense;
}

export const Expense = models.Expense || model("Expense", ExpenseSchema);
