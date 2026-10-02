import { Schema, models, model } from "mongoose";
import { EXPENSE_METHODS } from "./Payment";

/** UI önayarları (manuel kategori de serbest) */
export const RECURRING_FIXED_CATEGORIES = [
  "kira",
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

const RecurringExpenseSchema = new Schema(
  {
    category: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, default: "" },
    amountNet: { type: Number, required: true, min: 0 },
    vatRate: { type: Number, enum: [0, 0.13, 0.24], default: 0 },
    method: { type: String, enum: EXPENSE_METHODS, default: "bank" },
    /** Her ay bu gün (yoksa 1). Ay daha kısaysa ayın son günü. */
    dayOfMonth: { type: Number, min: 1, max: 31, default: 1 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

RecurringExpenseSchema.index({ active: 1, category: 1 });

if (process.env.NODE_ENV === "development" && models.RecurringExpense) {
  delete models.RecurringExpense;
}

export const RecurringExpense =
  models.RecurringExpense ||
  model("RecurringExpense", RecurringExpenseSchema);
