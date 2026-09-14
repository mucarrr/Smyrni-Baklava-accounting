import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { PriceList, Sale } from "@/lib/models/Sale";
import { Types } from "mongoose";

/**
 * Müşteriye özel birim fiyatlar.
 * PriceList + (yoksa) son satış satırından doldurulur.
 */
export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const partyId = new URL(req.url).searchParams.get("partyId");
  if (!partyId || !Types.ObjectId.isValid(partyId)) {
    return NextResponse.json({ error: "partyId gerekli" }, { status: 400 });
  }

  await connectDb();

  const prices: Record<string, number> = {};

  const list = await PriceList.find({ partyId }).lean();
  for (const row of list) {
    prices[String(row.productId)] = row.unitPrice ?? 0;
  }

  /** PriceList boş ürünler için son satış fiyatı */
  const recent = await Sale.find({
    partyId,
    isOpening: { $ne: true },
    "lines.0": { $exists: true },
  })
    .sort({ date: -1, createdAt: -1 })
    .limit(40)
    .select("lines.productId lines.unitPrice")
    .lean();

  for (const sale of recent) {
    for (const line of sale.lines ?? []) {
      const pid = String(line.productId);
      if (prices[pid] == null && line.unitPrice != null) {
        prices[pid] = line.unitPrice;
      }
    }
  }

  return NextResponse.json({ partyId, prices });
}
