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
import {
  restoreSupplierCredit,
  settleSupplierExcess,
  takeSupplierCredit,
} from "@/lib/supplier-credit";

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

    const cash = roundMoney(data.paidAmount ?? 0);
    const creditApplied = await takeSupplierCredit(
      data.partyId,
      totals.totalGross
    );
    const room = roundMoney(Math.max(0, totals.totalGross - creditApplied));
    const appliedCash = roundMoney(Math.min(cash, room));
    const excess = roundMoney(cash - appliedCash);
    const noteBits = [(data.note ?? "").trim()];
    if (creditApplied > 0.0001) {
      noteBits.push(`avans ${creditApplied.toFixed(2)} EUR düşüldü`);
    }

    let purchase;
    try {
      purchase = await Purchase.create({
        partyId: data.partyId,
        date,
        invoiceNo: data.invoiceNo ?? "",
        note: noteBits.filter(Boolean).join(" · "),
        lines,
        ...totals,
        paidAmount: roundMoney(creditApplied + appliedCash),
      });
    } catch (err) {
      await restoreSupplierCredit(data.partyId, creditApplied);
      throw err;
    }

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

    if (cash > 0) {
      await Payment.create({
        partyId: data.partyId,
        direction: "pay",
        amount: cash,
        method: data.paymentMethod ?? "cash",
        date,
        purchaseId: purchase._id,
        note:
          excess > 0.0001
            ? `Alım ödemesi · fazla ${excess.toFixed(2)} EUR`
            : "Alım ödemesi",
      });
    }

    const settled =
      excess > 0.0001
        ? await settleSupplierExcess(data.partyId, excess, String(purchase._id))
        : { appliedToDebts: 0, creditAdded: 0, purchaseCredit: 0 };

    const populated = await Purchase.findById(purchase._id)
      .populate("partyId", "name")
      .lean();
    return NextResponse.json(
      {
        ...populated,
        creditApplied,
        appliedToOtherDebts: settled.appliedToDebts,
        creditAdded: settled.creditAdded,
        purchaseCredit: settled.purchaseCredit,
      },
      { status: 201 }
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
