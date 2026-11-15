import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession, requireWriteSession } from "@/lib/api";
import { Purchase } from "@/lib/models/Purchase";
import { Payment } from "@/lib/models/Payment";
import { roundMoney } from "@/lib/vat";
import { settleSupplierExcess } from "@/lib/supplier-credit";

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

/** Faturaya sonradan ödeme — fazlası diğer borçlara / tedarikçi avansına */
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
    const purchase = await Purchase.findById(id);
    if (!purchase) {
      return NextResponse.json({ error: "Alım bulunamadı" }, { status: 404 });
    }

    const amount = roundMoney(parsed.data.amount);
    const remaining = roundMoney(
      (purchase.totalGross ?? 0) - (purchase.paidAmount ?? 0)
    );
    const applied = roundMoney(Math.min(amount, Math.max(remaining, 0)));
    const excess = roundMoney(amount - applied);

    const date = toUtcNoon(parsed.data.date);
    const payment = await Payment.create({
      partyId: purchase.partyId,
      direction: "pay",
      amount,
      method: parsed.data.method ?? "cash",
      date,
      purchaseId: purchase._id,
      note:
        parsed.data.note?.trim() ||
        (excess > 0.0001
          ? `${purchase.isOpening ? "Açılış borcu ödemesi" : "Tedarikçi ödemesi"} · fazla ${excess.toFixed(2)} EUR`
          : purchase.isOpening
            ? "Açılış borcu ödemesi"
            : "Tedarikçi ödemesi"),
    });

    purchase.paidAmount = roundMoney((purchase.paidAmount ?? 0) + applied);
    await purchase.save();

    const settled =
      excess > 0.0001
        ? await settleSupplierExcess(
            String(purchase.partyId),
            excess,
            String(purchase._id)
          )
        : { appliedToDebts: 0, creditAdded: 0, purchaseCredit: 0 };

    const populated = await Purchase.findById(purchase._id)
      .populate("partyId", "name")
      .lean();

    return NextResponse.json(
      {
        payment,
        purchase: populated,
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

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireSession();
  if (error) return error;

  const { id } = await params;
  await connectDb();
  const items = await Payment.find({ purchaseId: id, direction: "pay" })
    .sort({ date: -1 })
    .lean();
  return NextResponse.json(items);
}
