import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession, requireWriteSession } from "@/lib/api";
import { Party } from "@/lib/models/Party";
import { Payment } from "@/lib/models/Payment";
import { BranchCiro } from "@/lib/models/BranchCiro";
import {
  applyReceiveToOpenSales,
  reverseReceiveAllocations,
} from "@/lib/customer-credit";
import { roundMoney } from "@/lib/vat";
import "@/lib/models/register";

const schema = z.object({
  partyId: z.string().min(1),
  date: z.string().min(1),
  cashAmount: z.number().min(0).optional().default(0),
  bankAmount: z.number().min(0).optional().default(0),
  note: z.string().optional(),
});

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const sp = new URL(req.url).searchParams;
  const partyId = sp.get("partyId") || "";
  const month = sp.get("month") || "";

  await connectDb();
  const filter: Record<string, unknown> = {};
  if (partyId) filter.partyId = partyId;
  if (/^\d{4}-\d{2}$/.test(month)) {
    const [y, m] = month.split("-").map(Number);
    filter.date = {
      $gte: new Date(Date.UTC(y, m - 1, 1)),
      $lt: new Date(Date.UTC(y, m, 1)),
    };
  }

  const items = await BranchCiro.find(filter)
    .sort({ date: -1, createdAt: -1 })
    .limit(200)
    .populate("partyId", "name type owned")
    .lean();
  return NextResponse.json(items);
}

export async function POST(req: Request) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const data = parsed.data;
  const cash = roundMoney(data.cashAmount ?? 0);
  const bank = roundMoney(data.bankAmount ?? 0);
  if (cash + bank <= 0.0001) {
    return NextResponse.json(
      { error: "Nakit veya banka tutarı girin" },
      { status: 400 }
    );
  }

  try {
    await connectDb();
    const party = await Party.findById(data.partyId);
    if (
      !party ||
      party.active === false ||
      party.type !== "store" ||
      !party.owned
    ) {
      return NextResponse.json(
        { error: "Kendi şube (owned) seçin" },
        { status: 400 }
      );
    }

    const date = toUtcNoon(data.date);
    const noteBase =
      (data.note || "").trim() || `Şube cirosu · ${party.name}`;
    const total = roundMoney(cash + bank);

    let cashPaymentId;
    let bankPaymentId;
    if (cash > 0.0001) {
      const p = await Payment.create({
        partyId: party._id,
        direction: "receive",
        amount: cash,
        method: "cash",
        date,
        note: `${noteBase} · nakit`,
      });
      cashPaymentId = p._id;
    }
    if (bank > 0.0001) {
      const p = await Payment.create({
        partyId: party._id,
        direction: "receive",
        amount: bank,
        method: "bank",
        date,
        note: `${noteBase} · banka`,
      });
      bankPaymentId = p._id;
    }

    const settled = await applyReceiveToOpenSales(String(party._id), total);

    try {
      const row = await BranchCiro.create({
        partyId: party._id,
        date,
        cashAmount: cash,
        bankAmount: bank,
        note: (data.note || "").trim(),
        cashPaymentId,
        bankPaymentId,
        appliedAllocations: settled.allocations.map((a) => ({
          saleId: a.saleId,
          amount: a.amount,
        })),
        creditAdded: settled.creditAdded,
      });

      const populated = await BranchCiro.findById(row._id)
        .populate("partyId", "name type owned")
        .lean();
      return NextResponse.json(
        {
          ...populated,
          appliedToDebts: settled.appliedToDebts,
          creditAdded: settled.creditAdded,
          saleCredit: settled.saleCredit,
        },
        { status: 201 }
      );
    } catch (err) {
      await reverseReceiveAllocations(
        String(party._id),
        settled.allocations,
        settled.creditAdded
      );
      const payIds = [cashPaymentId, bankPaymentId].filter(Boolean);
      if (payIds.length) await Payment.deleteMany({ _id: { $in: payIds } });
      throw err;
    }
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
