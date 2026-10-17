import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession, requireWriteSession } from "@/lib/api";
import { applyStockMovement } from "@/lib/stock";
import { STOCK_TYPES, StockMovement } from "@/lib/models/StockMovement";

const schema = z.object({
  materialId: z.string().min(1),
  type: z.enum(["opening", "consume", "adjust"]),
  qty: z.number().refine((n) => n !== 0),
  unitPrice: z.number().min(0).optional(),
  vatRate: z.union([z.literal(0), z.literal(0.13), z.literal(0.24)]).optional(),
  date: z.string().min(1),
  note: z.string().optional(),
  code: z.string().optional(),
  expiryDate: z.string().optional(),
  sourceMovementId: z.string().optional(),
});

const ALLOWED_STOCK_TYPES = new Set<string>(STOCK_TYPES);

export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const { searchParams } = new URL(req.url);
  const materialId = searchParams.get("materialId");
  const type = searchParams.get("type");
  const limit = Number(searchParams.get("limit") ?? 50);

  await connectDb();
  const filter: Record<string, unknown> = {};
  if (materialId) filter.materialId = materialId;
  if (type) {
    const types = type
      .split(",")
      .map((t) => t.trim())
      .filter((t) => ALLOWED_STOCK_TYPES.has(t));
    if (types.length === 1) filter.type = types[0];
    else if (types.length > 1) filter.type = { $in: types };
  }
  const items = await StockMovement.find(filter)
    .sort({ date: -1, createdAt: -1 })
    .limit(Math.min(limit, 500))
    .populate("materialId", "name unit code")
    .populate("partyId", "name")
    .populate("purchaseId", "invoiceNo totalGross paidAmount")
    .lean();

  return NextResponse.json(items);
}

export async function POST(req: Request) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { type, qty, expiryDate, ...rest } = parsed.data;
  // opening/adjust: kullanıcı miktarı işaretli verebilir; consume her zaman çıkış
  let signedQty = qty;
  if (type === "consume") signedQty = -Math.abs(qty);
  if (type === "opening") signedQty = Math.abs(qty);

  try {
    await connectDb();
    const movement = await applyStockMovement({
      ...rest,
      type,
      qty: signedQty,
      date: new Date(rest.date),
      expiryDate: expiryDate ? new Date(expiryDate) : undefined,
    });
    return NextResponse.json(movement, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
