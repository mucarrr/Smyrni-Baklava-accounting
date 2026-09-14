import { Schema, models, model } from "mongoose";

export const MATERIAL_UNITS = ["kg", "lt", "adet", "paket", "koli"] as const;

/** Ürün kategorileriyle aynı */
export const MATERIAL_CATEGORIES = [
  "BAKLAVA",
  "LOKUM",
  "SÜTLÜ TATLILAR",
  "DONDURMA",
  "ÇIKOLATA",
  "TİCARİ MALLAR",
] as const;

export type MaterialCategory = (typeof MATERIAL_CATEGORIES)[number];

/** Eski stok kategorileri → ürün kategorileri */
export function normalizeMaterialCategory(
  cat?: string | null
): MaterialCategory {
  const c = (cat || "").trim();
  if ((MATERIAL_CATEGORIES as readonly string[]).includes(c)) {
    return c as MaterialCategory;
  }
  const key = c.toLocaleLowerCase("tr-TR");
  const legacy: Record<string, MaterialCategory> = {
    baklava: "BAKLAVA",
    lokum: "LOKUM",
    ambalaj: "TİCARİ MALLAR",
    ticari: "TİCARİ MALLAR",
    diger: "TİCARİ MALLAR",
    diğer: "TİCARİ MALLAR",
    "sütlü tatlılar": "SÜTLÜ TATLILAR",
    dondurma: "DONDURMA",
    çikolata: "ÇIKOLATA",
    cikolata: "ÇIKOLATA",
    "ticari mallar": "TİCARİ MALLAR",
  };
  return legacy[key] ?? "BAKLAVA";
}

/** Okuma uyumu: eski küçük harf değerler de şemada kalsın */
const MATERIAL_CATEGORY_ENUM = [
  ...MATERIAL_CATEGORIES,
  "baklava",
  "lokum",
  "ambalaj",
  "ticari",
  "diger",
] as const;

const MaterialSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    /** Ürün / stok kodu */
    code: { type: String, default: "", trim: true },
    unit: { type: String, enum: MATERIAL_UNITS, required: true },
    category: {
      type: String,
      enum: MATERIAL_CATEGORY_ENUM,
      default: "BAKLAVA",
    },
    vatRate: { type: Number, enum: [0, 0.13, 0.24], default: 0.13 },
    /** Anlık miktar — hareketlerden güncellenir */
    qtyOnHand: { type: Number, default: 0 },
    /** Son alım birim fiyatı (KDV hariç, EUR) */
    lastPurchasePrice: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
    notes: { type: String, default: "" },
  },
  { timestamps: true }
);

MaterialSchema.index({ name: 1 });
MaterialSchema.index({ code: 1 });
MaterialSchema.index({ category: 1, active: 1 });

// Dev hot reload: eski şemada code yoksa kaydetmiyordu
if (process.env.NODE_ENV === "development" && models.Material) {
  delete models.Material;
}
export const Material = models.Material || model("Material", MaterialSchema);
