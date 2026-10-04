import { NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Purchase } from "@/lib/models/Purchase";

/** Tedarikçi + hammadde için son alım net birim fiyatı */
export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const partyId = new URL(req.url).searchParams.get("partyId");
  if (!partyId || !Types.ObjectId.isValid(partyId)) {
    return NextResponse.json({ error: "partyId gerekli" }, { status: 400 });
  }

  await connectDb();

  const rows = await Purchase.aggregate<{
    _id: Types.ObjectId;
    unitPriceNet: number;
  }>([
    {
      $match: {
        partyId: new Types.ObjectId(partyId),
        isOpening: { $ne: true },
      },
    },
    { $sort: { date: -1, createdAt: -1 } },
    { $unwind: "$lines" },
    {
      $group: {
        _id: "$lines.materialId",
        unitPriceNet: { $first: "$lines.unitPriceNet" },
      },
    },
  ]);

  const prices: Record<string, number> = {};
  for (const row of rows) {
    if (row._id == null || row.unitPriceNet == null) continue;
    prices[String(row._id)] = row.unitPriceNet;
  }

  return NextResponse.json({ partyId, prices });
}
