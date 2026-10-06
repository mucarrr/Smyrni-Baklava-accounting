import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Party } from "@/lib/models/Party";
import { Product, normalizeProductCategory } from "@/lib/models/Product";
import { PriceList, Sale } from "@/lib/models/Sale";
import { roundMoney } from "@/lib/vat";

/** Şubelerin son alış (satış) net birim fiyatları */
export async function GET() {
  const { error } = await requireSession();
  if (error) return error;

  await connectDb();

  const stores = await Party.find({ type: "store", active: { $ne: false } })
    .select("name")
    .sort({ name: 1 })
    .lean();
  const ids = stores.map((s) => s._id);

  const [listed, fromSales, products] = await Promise.all([
    PriceList.find({ partyId: { $in: ids } })
      .select("partyId productId unitPrice")
      .lean(),
    Sale.aggregate<{
      _id: { partyId: unknown; productId: unknown };
      unitPrice: number;
    }>([
      {
        $match: {
          partyId: { $in: ids },
          isOpening: { $ne: true },
        },
      },
      { $sort: { date: -1, createdAt: -1 } },
      { $unwind: "$lines" },
      {
        $group: {
          _id: {
            partyId: "$partyId",
            productId: "$lines.productId",
          },
          unitPrice: { $first: "$lines.unitPrice" },
        },
      },
    ]),
    Product.find().select("name unit category").lean(),
  ]);

  const productById = new Map(
    products.map((p) => [
      String(p._id),
      {
        name: p.name,
        unit: p.unit || "",
        category: normalizeProductCategory(p.category),
      },
    ])
  );

  const priceByParty = new Map<string, Map<string, number>>();
  function put(partyId: unknown, productId: unknown, unitPrice: number) {
    const partyKey = String(partyId);
    const productKey = String(productId);
    if (!partyKey || !productKey || unitPrice == null) return;
    let map = priceByParty.get(partyKey);
    if (!map) {
      map = new Map();
      priceByParty.set(partyKey, map);
    }
    map.set(productKey, unitPrice);
  }

  for (const row of fromSales) {
    put(row._id.partyId, row._id.productId, row.unitPrice);
  }
  for (const row of listed) {
    put(row.partyId, row.productId, row.unitPrice ?? 0);
  }

  const storeName = new Map(stores.map((s) => [String(s._id), s.name]));
  const byProduct = new Map<string, Map<number, string[]>>();
  for (const [partyId, productsOfStore] of priceByParty) {
    const name = storeName.get(partyId);
    if (!name) continue;
    for (const [productId, unitPrice] of productsOfStore) {
      const price = roundMoney(unitPrice);
      let prices = byProduct.get(productId);
      if (!prices) {
        prices = new Map();
        byProduct.set(productId, prices);
      }
      const names = prices.get(price) ?? [];
      names.push(name);
      prices.set(price, names);
    }
  }

  const rows = [...byProduct.entries()]
    .flatMap(([productId, prices]) => {
      const product = productById.get(productId);
      const shared = prices.size === 1;
      return [...prices.entries()].map(([unitPrice, names]) => ({
        productId,
        name: product?.name || "Ürün",
        category: product?.category || "TİCARİ MALLAR",
        unit: product?.unit || "",
        unitPrice,
        stores: shared ? "" : names.sort((a, b) => a.localeCompare(b, "tr")).join(", "),
      }));
    })
    .sort(
      (a, b) =>
        a.category.localeCompare(b.category, "tr") ||
        a.name.localeCompare(b.name, "tr") ||
        a.unitPrice - b.unitPrice
    );

  return NextResponse.json({ prices: rows });
}
