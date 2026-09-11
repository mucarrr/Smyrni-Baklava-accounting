import { Schema, models, model, Types } from "mongoose";

export const PRODUCT_UNITS = ["tepsi", "kg", "adet"] as const;
export const PRODUCT_CATEGORIES = ["baklava", "lokum", "diger"] as const;

const ProductSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    category: {
      type: String,
      enum: PRODUCT_CATEGORIES,
      default: "baklava",
    },
    unit: { type: String, enum: PRODUCT_UNITS, default: "tepsi" },
    defaultSalePrice: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

ProductSchema.index({ name: 1 });

const RecipeLineSchema = new Schema(
  {
    materialId: {
      type: Types.ObjectId,
      ref: "Material",
      required: true,
    },
    qty: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

/** 1 ürün birimi (örn. 1 tepsi) için BOM */
const RecipeSchema = new Schema(
  {
    productId: {
      type: Types.ObjectId,
      ref: "Product",
      required: true,
      unique: true,
    },
    lines: { type: [RecipeLineSchema], default: [] },
    wastePercent: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const Product = models.Product || model("Product", ProductSchema);
export const Recipe = models.Recipe || model("Recipe", RecipeSchema);
