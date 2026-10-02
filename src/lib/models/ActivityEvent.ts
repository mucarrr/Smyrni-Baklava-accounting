import { Schema, models, model } from "mongoose";

/** Silinen ve düzeltilen işlemlerin son hareketler izi */
const ActivityEventSchema = new Schema(
  {
    action: {
      type: String,
      enum: ["delete", "update"],
      default: "delete",
      index: true,
    },
    entityKind: {
      type: String,
      enum: [
        "sale",
        "purchase",
        "payment",
        "expense",
        "stock",
        "party",
        "product",
        "other",
      ],
      required: true,
    },
    title: { type: String, required: true },
    detail: { type: String, default: "" },
    amount: { type: Number, default: null },
    href: { type: String, default: "/" },
    /** Orijinal belge tarihi */
    entityDate: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

ActivityEventSchema.index({ createdAt: -1 });

if (process.env.NODE_ENV === "development" && models.ActivityEvent) {
  delete models.ActivityEvent;
}

export const ActivityEvent =
  models.ActivityEvent || model("ActivityEvent", ActivityEventSchema);
