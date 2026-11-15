import { Product } from "@/lib/models/Product";
import { PriceList } from "@/lib/models/Sale";
import { unitCostForProduct } from "@/lib/stock";
import { roundMoney, grossFromNetByVatRate } from "@/lib/vat";

export type SaleLineInput = {
  productId: string;
  qty: number;
  unitPrice?: number;
};

export type BuildSaleLinesOptions = {
  /** false = faturasız: KDV eklenmez (vatRate=0, brüt=net) */
  invoiced?: boolean;
};

export async function buildSaleLines(
  partyId: string,
  inputLines: SaleLineInput[],
  options: BuildSaleLinesOptions = {}
) {
  const invoiced = options.invoiced !== false;
  const lines = [];
  const netByVat: { net: number; vatRate: number }[] = [];
  let totalCogs = 0;

  for (const line of inputLines) {
    const product = await Product.findById(line.productId);
    if (!product) throw new Error("Ürün bulunamadı");

    const priceRow = await PriceList.findOne({
      partyId,
      productId: line.productId,
    }).lean();

    const unitPrice =
      line.unitPrice ??
      priceRow?.unitPrice ??
      product.defaultSalePrice ??
      0;

    const productVat =
      product.vatRate === 0 || product.vatRate === 0.24
        ? product.vatRate
        : 0.13;
    const vatRate = invoiced ? productVat : 0;

    const unitCost = await unitCostForProduct(line.productId);
    const lineNet = roundMoney(line.qty * unitPrice);

    lines.push({
      productId: line.productId,
      qty: line.qty,
      unitPrice,
      vatRate,
      unitCost,
    });
    netByVat.push({ net: lineNet, vatRate });
    totalCogs += line.qty * unitCost;
  }

  // KDV oran grubu toplamında yuvarlanır (satır satır değil) — eski satışlar DB’de olduğu gibi kalır
  const { totalNet, totalGross } = grossFromNetByVatRate(netByVat);

  return {
    lines,
    totalNet,
    totalGross,
    totalCogs: roundMoney(totalCogs),
    invoiced,
  };
}

/** Müşteri + ürün için son satış birim fiyatını kaydet (sonraki girişte önerilir) */
export async function rememberPartyPrices(
  partyId: string,
  lines: { productId: string; unitPrice: number }[]
) {
  for (const line of lines) {
    if (!line.productId || !(line.unitPrice >= 0)) continue;
    await PriceList.findOneAndUpdate(
      { partyId, productId: line.productId },
      { $set: { unitPrice: roundMoney(line.unitPrice) } },
      { upsert: true, new: true }
    );
  }
}
