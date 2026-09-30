import { NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Sale } from "@/lib/models/Sale";
import { Product, PRODUCT_CATEGORIES } from "@/lib/models/Product";
import { Party } from "@/lib/models/Party";
import { grossFromNet, roundMoney } from "@/lib/vat";

export const dynamic = "force-dynamic";

const TYPE_LABEL: Record<string, string> = {
  store: "Şube",
  wholesale: "Toptan",
  wholesale_teo: "Toptan TEO",
  person: "Şahıs",
};

type Agg = {
  qty: number;
  net: number;
  gross: number;
  cogs: number;
  saleIds: Set<string>;
};

function emptyAgg(): Agg {
  return { qty: 0, net: 0, gross: 0, cogs: 0, saleIds: new Set() };
}

function addLine(
  cur: Agg,
  qty: number,
  net: number,
  gross: number,
  cogs: number,
  saleId: string
) {
  cur.qty = roundMoney(cur.qty + qty);
  cur.net = roundMoney(cur.net + net);
  cur.gross = roundMoney(cur.gross + gross);
  cur.cogs = roundMoney(cur.cogs + cogs);
  cur.saleIds.add(saleId);
}

/** Aylık satılan ürün özeti — kategori / cari filtresi + şube kırılımı */
export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const url = new URL(req.url);
  const month = url.searchParams.get("month");
  const partyIdParam = url.searchParams.get("partyId")?.trim() || "";
  const categoryParam = url.searchParams.get("category")?.trim() || "";

  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json(
      { error: "month=yyyy-MM gerekli" },
      { status: 400 }
    );
  }

  if (partyIdParam && !Types.ObjectId.isValid(partyIdParam)) {
    return NextResponse.json({ error: "Geçersiz partyId" }, { status: 400 });
  }

  if (
    categoryParam &&
    !(PRODUCT_CATEGORIES as readonly string[]).includes(categoryParam)
  ) {
    return NextResponse.json({ error: "Geçersiz kategori" }, { status: 400 });
  }

  const [y, m] = month.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));

  await connectDb();

  const sales = await Sale.find({
    date: { $gte: start, $lt: end },
    isOpening: { $ne: true },
  })
    .select("lines partyId")
    .lean();

  const productIds = new Set<string>();
  const partyIds = new Set<string>();
  for (const sale of sales) {
    partyIds.add(String(sale.partyId));
    for (const line of sale.lines ?? []) {
      const id = String(line.productId);
      if (id && id !== "undefined") productIds.add(id);
    }
  }

  const [products, parties] = await Promise.all([
    Product.find({ _id: { $in: [...productIds] } })
      .select("name unit category")
      .lean(),
    Party.find({ _id: { $in: [...partyIds] } })
      .select("name type")
      .lean(),
  ]);

  const productById = new Map(products.map((p) => [String(p._id), p]));
  const partyById = new Map(parties.map((p) => [String(p._id), p]));

  const byProduct = new Map<string, Agg>();
  const byParty = new Map<string, Agg>();
  const productSaleIds = new Set<string>();

  for (const sale of sales) {
    const saleId = String(sale._id);
    const salePartyId = String(sale.partyId);
    let saleCountedForProducts = false;

    for (const line of sale.lines ?? []) {
      const productId = String(line.productId);
      if (!productId || productId === "undefined") continue;

      const product = productById.get(productId);
      const category = product?.category || "";
      if (categoryParam && category !== categoryParam) continue;

      const qty = line.qty ?? 0;
      if (!(qty > 0)) continue;

      const unitPrice = line.unitPrice ?? 0;
      const unitCost = line.unitCost ?? 0;
      const vatRate =
        line.vatRate === 0 || line.vatRate === 0.13 || line.vatRate === 0.24
          ? line.vatRate
          : 0.13;

      const net = roundMoney(qty * unitPrice);
      const gross = grossFromNet(net, vatRate);
      const cogs = roundMoney(qty * unitCost);

      // Şube kırılımı: kategori filtresi uygulanır, cari filtresi uygulanmaz
      const partyAgg = byParty.get(salePartyId) ?? emptyAgg();
      addLine(partyAgg, qty, net, gross, cogs, saleId);
      byParty.set(salePartyId, partyAgg);

      // Ürün tablosu: hem kategori hem cari
      if (partyIdParam && salePartyId !== partyIdParam) continue;

      const pAgg = byProduct.get(productId) ?? emptyAgg();
      addLine(pAgg, qty, net, gross, cogs, saleId);
      byProduct.set(productId, pAgg);
      if (!saleCountedForProducts) {
        productSaleIds.add(saleId);
        saleCountedForProducts = true;
      }
    }
  }

  let totalQty = 0;
  let totalNet = 0;
  let totalGross = 0;
  let totalCogs = 0;

  const rows = [...byProduct.entries()].map(([productId, cur]) => {
    const p = productById.get(productId);
    const row = {
      productId,
      name: p?.name?.trim() || "—",
      unit: p?.unit || "",
      category: p?.category || "",
      qty: cur.qty,
      net: cur.net,
      gross: cur.gross,
      cogs: cur.cogs,
      saleCount: cur.saleIds.size,
    };
    totalQty = roundMoney(totalQty + row.qty);
    totalNet = roundMoney(totalNet + row.net);
    totalGross = roundMoney(totalGross + row.gross);
    totalCogs = roundMoney(totalCogs + row.cogs);
    return row;
  });

  rows.sort((a, b) => {
    if (b.qty !== a.qty) return b.qty - a.qty;
    return a.name.localeCompare(b.name, "tr");
  });

  const partyRows = [...byParty.entries()].map(([id, cur]) => {
    const p = partyById.get(id);
    const type = p?.type || "";
    return {
      partyId: id,
      name: p?.name?.trim() || "—",
      type,
      typeLabel: TYPE_LABEL[type] || type || "—",
      qty: cur.qty,
      net: cur.net,
      gross: cur.gross,
      cogs: cur.cogs,
      saleCount: cur.saleIds.size,
    };
  });

  partyRows.sort((a, b) => {
    if (b.gross !== a.gross) return b.gross - a.gross;
    return a.name.localeCompare(b.name, "tr");
  });

  const filterParties = parties
    .map((p) => ({
      _id: String(p._id),
      name: p.name?.trim() || "—",
      type: p.type || "",
      typeLabel: TYPE_LABEL[p.type || ""] || p.type || "—",
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));

  const label = start.toLocaleDateString("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  return NextResponse.json({
    month,
    label,
    filters: {
      partyId: partyIdParam || null,
      category: categoryParam || null,
      parties: filterParties,
      categories: [...PRODUCT_CATEGORIES],
    },
    rows,
    byParty: partyRows,
    totals: {
      qty: totalQty,
      net: totalNet,
      gross: totalGross,
      cogs: totalCogs,
      productCount: rows.length,
      salesCount: productSaleIds.size,
      partyCount: partyRows.length,
    },
  });
}
