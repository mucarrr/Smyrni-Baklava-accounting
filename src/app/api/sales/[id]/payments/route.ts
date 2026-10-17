import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession, requireWriteSession } from "@/lib/api";
import { Sale } from "@/lib/models/Sale";
import { Payment } from "@/lib/models/Payment";
import { roundMoney } from "@/lib/vat";
import { settleCustomerExcess } from "@/lib/customer-credit";

const schema = z.object({
  amount: z.number().positive(),
  date: z.string().min(1),
  method: z.enum(["cash", "bank"]).optional(),
  note: z.string().optional(),
});

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

/** Satışa sonradan tahsilat */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const { id } = await params;
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    await connectDb();
    const sale = await Sale.findById(id);
    if (!sale) {
      return NextResponse.json({ error: "Satış bulunamadı" }, { status: 404 });
    }

    const amount = roundMoney(parsed.data.amount);
    const remaining = roundMoney(
      (sale.totalRevenue ?? 0) - (sale.paidAmount ?? 0)
    );
    const applied = roundMoney(Math.min(amount, Math.max(remaining, 0)));
    const excess = roundMoney(amount - applied);

    const date = toUtcNoon(parsed.data.date);
    const payment = await Payment.create({
      partyId: sale.partyId,
      direction: "receive",
      amount,
      method: parsed.data.method ?? "cash",
      date,
      saleId: sale._id,
      note:
        parsed.data.note?.trim() ||
        (excess > 0.0001
          ? `Satış tahsilatı · fazla ${excess.toFixed(2)} EUR`
          : "Satış tahsilatı"),
    });

    sale.paidAmount = roundMoney((sale.paidAmount ?? 0) + applied);
    await sale.save();

    const settled =
      excess > 0.0001
        ? await settleCustomerExcess(
            String(sale.partyId),
            excess,
            String(sale._id)
          )
        : { appliedToDebts: 0, creditAdded: 0, saleCredit: 0 };

    const populated = await Sale.findById(sale._id)
      .populate("partyId", "name type")
      .lean();

    return NextResponse.json(
      {
        payment,
        sale: populated,
        appliedToOtherDebts: settled.appliedToDebts,
        creditAdded: settled.creditAdded,
        saleCredit: settled.saleCredit,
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

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireSession();
  if (error) return error;

  const { id } = await params;
  await connectDb();
  const items = await Payment.find({ saleId: id, direction: "receive" })
    .sort({ date: -1 })
    .lean();
  return NextResponse.json(items);
}
