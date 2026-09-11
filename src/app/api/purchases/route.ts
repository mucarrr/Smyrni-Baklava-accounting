import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Purchase } from "@/lib/models/Purchase";
import { applyStockMovement, purchaseTotals } from "@/lib/stock";
import { Payment } from "@/lib/models/Payment";

const lineSchema = z.object({
  materialId: z.string().min(1),
  qty: z.number().positive(),
  unitPriceNet: z.number().min(0),
  vatRate: z.union([z.literal(0), z.literal(0.13), z.literal(0.24)]),
});

const schema = z.object({
  partyId: z.string().min(1),
  date: z.string().min(1),
  invoiceNo: z.string().optional(),
  note: z.string().optional(),
  paidAmount: z.number().min(0).optional(),
  lines: z.array(lineSchema).min(1),
});

export async function GET() {
  const { error } = await requireSession();
  if (error) return error;

  await connectDb();
  const items = await Purchase.find()
    .sort({ date: -1 })
    .limit(100)
    .populate("partyId", "name")
    .lean();
  return NextResponse.json(items);
}

export async function POST(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const data = parsed.data;
  const totals = purchaseTotals(data.lines);
  const date = new Date(data.date);

  try {
    await connectDb();
    const purchase = await Purchase.create({
      partyId: data.partyId,
      date,
      invoiceNo: data.invoiceNo ?? "",
      note: data.note ?? "",
      lines: data.lines,
      ...totals,
      paidAmount: data.paidAmount ?? 0,
    });

    for (const line of data.lines) {
      await applyStockMovement({
        materialId: line.materialId,
        type: "purchase",
        qty: line.qty,
        unitPrice: line.unitPriceNet,
        vatRate: line.vatRate,
        date,
        partyId: data.partyId,
        purchaseId: purchase._id,
        note: data.invoiceNo ? `Fatura ${data.invoiceNo}` : "Alım",
      });
    }

    if ((data.paidAmount ?? 0) > 0) {
      await Payment.create({
        partyId: data.partyId,
        direction: "pay",
        amount: data.paidAmount,
        method: "cash",
        date,
        purchaseId: purchase._id,
        note: "Alım ödemesi",
      });
    }

    return NextResponse.json(purchase, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
