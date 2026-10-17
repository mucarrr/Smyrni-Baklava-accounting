import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession, requireWriteSession } from "@/lib/api";
import { Purchase } from "@/lib/models/Purchase";
import { Material } from "@/lib/models/Material";
import { applyStockMovement, purchaseTotals } from "@/lib/stock";
import { Payment } from "@/lib/models/Payment";
import { Party } from "@/lib/models/Party";
import { roundMoney } from "@/lib/vat";

const lineSchema = z.object({
  materialId: z.string().min(1),
  qty: z.number().positive(),
  unitPriceNet: z.number().min(0),
  vatRate: z.union([z.literal(0), z.literal(0.13), z.literal(0.24)]),
  expiryDate: z.string().optional(),
});

const schema = z.object({
  partyId: z.string().min(1),
  date: z.string().min(1),
  invoiceNo: z.string().optional(),
  note: z.string().optional(),
  paidAmount: z.number().min(0).optional(),
  paymentMethod: z.enum(["cash", "bank"]).optional(),
  lines: z.array(lineSchema).min(1),
});

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

export async function GET() {
  const { error } = await requireSession();
  if (error) return error;

  await connectDb();
  const items = await Purchase.find()
    .sort({ date: -1 })
    .limit(200)
    .populate("partyId", "name")
    .populate("lines.materialId", "name unit code")
    .lean();

  const paidIds = items
    .filter((p) => roundMoney(p.paidAmount ?? 0) > 0.0001)
    .map((p) => p._id);
  const payments = paidIds.length
    ? await Payment.find({
        purchaseId: { $in: paidIds },
        direction: "pay",
      })
        .sort({ date: -1, createdAt: -1 })
        .lean()
    : [];
  const paidCashById = new Map<string, number>();
  const paidBankById = new Map<string, number>();
  for (const pay of payments) {
    const key = String(pay.purchaseId);
    const amt = roundMoney(pay.amount ?? 0);
    if (pay.method === "bank") {
      paidBankById.set(key, roundMoney((paidBankById.get(key) ?? 0) + amt));
    } else {
      paidCashById.set(key, roundMoney((paidCashById.get(key) ?? 0) + amt));
    }
  }

  return NextResponse.json(
    items.map((p) => {
      const id = String(p._id);
      const paidCash = paidCashById.get(id) ?? 0;
      const paidBank = paidBankById.get(id) ?? 0;
      const payMethods: string[] = [];
      if (paidCash > 0.0001) payMethods.push("cash");
      if (paidBank > 0.0001) payMethods.push("bank");
      return {
        ...p,
        paidCash,
        paidBank,
        payMethod: payMethods[0] ?? null,
        payMethods,
      };
    })
  );
}

export async function POST(req: Request) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const data = parsed.data;
  const totals = purchaseTotals(data.lines);
  const date = toUtcNoon(data.date);

  try {
    await connectDb();
    const party = await Party.findById(data.partyId).lean();
    if (!party) throw new Error("Tedarikçi bulunamadı");

    const lines = data.lines.map((line) => ({
      materialId: line.materialId,
      qty: line.qty,
      unitPriceNet: line.unitPriceNet,
      vatRate: line.vatRate,
      expiryDate: line.expiryDate?.trim()
        ? toUtcNoon(line.expiryDate.trim())
        : undefined,
    }));

    const purchase = await Purchase.create({
      partyId: data.partyId,
      date,
      invoiceNo: data.invoiceNo ?? "",
      note: data.note ?? "",
      lines,
      ...totals,
      paidAmount: data.paidAmount ?? 0,
    });

    for (const line of lines) {
      const mat = await Material.findById(line.materialId).lean();
      const invoice = (data.invoiceNo ?? "").trim();
      const noteParts = [
        `Alım · ${party.name}`,
        invoice ? `Fatura ${invoice}` : null,
      ].filter(Boolean);

      await applyStockMovement({
        materialId: line.materialId,
        type: "purchase",
        qty: line.qty,
        unitPrice: line.unitPriceNet,
        vatRate: line.vatRate,
        date,
        code: mat?.code ?? "",
        expiryDate: line.expiryDate,
        partyId: data.partyId,
        purchaseId: purchase._id,
        note: noteParts.join(" · "),
      });
    }

    const paid = roundMoney(data.paidAmount ?? 0);
    if (paid > 0) {
      if (paid > totals.totalGross + 0.0001) {
        throw new Error("Ödenen tutar faturadan büyük olamaz");
      }
      await Payment.create({
        partyId: data.partyId,
        direction: "pay",
        amount: paid,
        method: data.paymentMethod ?? "cash",
        date,
        purchaseId: purchase._id,
        note: "Alım ödemesi",
      });
    }

    const populated = await Purchase.findById(purchase._id)
      .populate("partyId", "name")
      .lean();
    return NextResponse.json(populated, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
