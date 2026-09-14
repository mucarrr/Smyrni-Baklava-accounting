import { Schema, models, model, Types } from "mongoose";

export const PRODUCT_UNITS = [
  "büyük tepsi",
  "mini tepsi",
  "küçük tepsi",
  "yuvarlak tepsi",
  "mini yuvarlak tepsi",
  "kg",
  "adet",
  /** eski kayıt uyumu */
  "tepsi",
] as const;

export const PRODUCT_CATEGORIES = [
  "BAKLAVA",
  "LOKUM",
  "SÜTLÜ TATLILAR",
  "DONDURMA",
  "ÇIKOLATA",
  "TİCARİ MALLAR",
] as const;

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

/** Eski küçük harf kategorileri → yeni */
export function normalizeProductCategory(
  cat?: string | null
): ProductCategory {
  const c = (cat || "").trim();
  if ((PRODUCT_CATEGORIES as readonly string[]).includes(c)) {
    return c as ProductCategory;
  }
  const key = c.toLocaleLowerCase("tr-TR");
  const legacy: Record<string, ProductCategory> = {
    baklava: "BAKLAVA",
    lokum: "LOKUM",
    diger: "TİCARİ MALLAR",
    diğer: "TİCARİ MALLAR",
  };
  return legacy[key] ?? "BAKLAVA";
}

const ProductSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    category: {
      type: String,
      enum: PRODUCT_CATEGORIES,
      default: "BAKLAVA",
    },
    unit: { type: String, enum: PRODUCT_UNITS, default: "büyük tepsi" },
    /** Varsayılan satış birim fiyatı — KDV hariç (net), EUR */
    defaultSalePrice: { type: Number, default: 0 },
    /** Satış KDV oranı (fiyat net üzerine uygulanır) */
    vatRate: { type: Number, enum: [0, 0.13, 0.24], default: 0.13 },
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

// Dev hot reload: enum değişince eski şema kalmasın
if (process.env.NODE_ENV === "development") {
  if (models.Product) delete models.Product;
  if (models.Recipe) delete models.Recipe;
}

export const Product = models.Product || model("Product", ProductSchema);
export const Recipe = models.Recipe || model("Recipe", RecipeSchema);
