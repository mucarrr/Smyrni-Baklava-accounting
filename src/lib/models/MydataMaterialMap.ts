import { Schema, models, model, Types } from "mongoose";

/** Gelen fatura kalem kodu → dahili Material */
const MydataMaterialMapSchema = new Schema(
  {
    itemCode: { type: String, required: true, trim: true },
    materialId: { type: Types.ObjectId, ref: "Material", required: true },
    lastDescription: { type: String, default: "" },
  },
  { timestamps: true }
);

MydataMaterialMapSchema.index({ itemCode: 1 }, { unique: true });

if (process.env.NODE_ENV === "development" && models.MydataMaterialMap) {
  delete models.MydataMaterialMap;
}

export const MydataMaterialMap =
  models.MydataMaterialMap ||
  model("MydataMaterialMap", MydataMaterialMapSchema);
