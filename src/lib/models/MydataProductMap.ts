import { Schema, models, model, Types } from "mongoose";

/** Epsilon / myDATA ürün kodu → dahili Product */
const MydataProductMapSchema = new Schema(
  {
    itemCode: { type: String, required: true, trim: true },
    productId: { type: Types.ObjectId, ref: "Product", required: true },
    /** Son görülen Yunanca açıklama (referans) */
    lastDescription: { type: String, default: "" },
  },
  { timestamps: true }
);

MydataProductMapSchema.index({ itemCode: 1 }, { unique: true });

if (process.env.NODE_ENV === "development" && models.MydataProductMap) {
  delete models.MydataProductMap;
}

export const MydataProductMap =
  models.MydataProductMap || model("MydataProductMap", MydataProductMapSchema);
