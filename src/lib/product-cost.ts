import { Material } from "@/lib/models/Material";
import { Product, Recipe, normalizeProductCategory } from "@/lib/models/Product";
import { roundMoney } from "@/lib/vat";

export type ProductCostLine = {
  materialId: string;
  materialName: string;
  materialUnit: string;
  qty: number;
  lastPurchasePrice: number;
  /** Fire dahil satır maliyeti */
  lineCost: number;
};

export type ProductCostRow = {
  productId: string;
  name: string;
  category: string;
  unit: string;
  salePriceNet: number;
  vatRate: number;
  wastePercent: number;
  hasRecipe: boolean;
  lines: ProductCostLine[];
  /** 1 ürün birimi maliyet (son alım × reçete × fire) */
  unitCost: number;
  /** Satış net − maliyet */
  margin: number;
  marginPercent: number | null;
};

/** Reçete + son alım fiyatına göre ürün birim maliyetleri */
export async function buildProductCostReport(): Promise<ProductCostRow[]> {
  const [products, recipes] = await Promise.all([
    Product.find({ active: true }).sort({ name: 1 }).lean(),
    Recipe.find().lean(),
  ]);

  const recipeByProduct = new Map(
    recipes.map((r) => [String(r.productId), r])
  );

  const materialIds = new Set<string>();
  for (const r of recipes) {
    for (const line of r.lines ?? []) {
      materialIds.add(String(line.materialId));
    }
  }

  const materials = materialIds.size
    ? await Material.find({ _id: { $in: [...materialIds] } }).lean()
    : [];
  const matById = new Map(materials.map((m) => [String(m._id), m]));

  return products.map((p) => {
    const productId = String(p._id);
    const recipe = recipeByProduct.get(productId);
    const salePriceNet = p.defaultSalePrice ?? 0;
    const vatRate = p.vatRate ?? 0.13;

    if (!recipe?.lines?.length) {
      return {
        productId,
        name: p.name,
        category: normalizeProductCategory(p.category),
        unit: p.unit,
        salePriceNet,
        vatRate,
        wastePercent: 0,
        hasRecipe: false,
        lines: [],
        unitCost: 0,
        margin: roundMoney(salePriceNet),
        marginPercent: salePriceNet > 0 ? 100 : null,
      };
    }

    const wastePercent = recipe.wastePercent ?? 0;
    const waste = 1 + wastePercent / 100;
    const lines: ProductCostLine[] = [];
    let unitCost = 0;

    for (const line of recipe.lines) {
      const mid = String(line.materialId);
      const mat = matById.get(mid);
      const lastPurchasePrice = mat?.lastPurchasePrice ?? 0;
      const lineCost = roundMoney(line.qty * lastPurchasePrice * waste);
      unitCost += lineCost;
      lines.push({
        materialId: mid,
        materialName: mat?.name ?? "?",
        materialUnit: mat?.unit ?? "",
        qty: line.qty,
        lastPurchasePrice,
        lineCost,
      });
    }

    unitCost = roundMoney(unitCost);
    const margin = roundMoney(salePriceNet - unitCost);
    const marginPercent =
      salePriceNet > 0.0001
        ? roundMoney((margin / salePriceNet) * 100)
        : null;

    return {
      productId,
      name: p.name,
      category: normalizeProductCategory(p.category),
      unit: p.unit,
      salePriceNet,
      vatRate,
      wastePercent,
      hasRecipe: true,
      lines,
      unitCost,
      margin,
      marginPercent,
    };
  });
}
