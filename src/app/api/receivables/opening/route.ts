import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Sale } from "@/lib/models/Sale";
import { Payment } from "@/lib/models/Payment";
import { Party, isReceivablePartyType } from "@/lib/models/Party";
import { roundMoney } from "@/lib/vat";
import {
  restoreCustomerCredit,
  settleCustomerExcess,
  takeCustomerCredit,
} from "@/lib/customer-credit";

const schema = z.object({
  partyId: z.string().min(1),
  date: z.string().min(1),
  /** Brüt açık alacak tutarı (EUR) */
  amount: z.number().positive(),
  note: z.string().optional(),
  paidAmount: z.number().min(0).optional(),
  paymentDate: z.string().min(1).optional(),
  paymentMethod: z.enum(["cash", "bank"]).optional(),
});

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

/** Mevcut açık alacak girişi — ciro / kar-zarara yazılmaz */
export async function POST(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const data = parsed.data;
  const amount = roundMoney(data.amount);
  const cash = roundMoney(data.paidAmount ?? 0);

  try {
    await connectDb();
    const party = await Party.findById(data.partyId).lean();
    if (!party || party.active === false) {
      return NextResponse.json({ error: "Cari bulunamadı" }, { status: 404 });
    }
    if (!isReceivablePartyType(party.type)) {
      return NextResponse.json(
        {
          error:
            "Açılış alacağı yalnızca şube / toptan / toptan TEO / şahıs için",
        },
        { status: 400 }
      );
    }

    const date = toUtcNoon(data.date);
    const creditApplied = await takeCustomerCredit(data.partyId, amount);
    const room = roundMoney(Math.max(0, amount - creditApplied));
    const appliedCash = roundMoney(Math.min(cash, room));
    const excess = roundMoney(cash - appliedCash);
    const noteBits = [
      (data.note || "").trim() || "Açılış alacağı (sisteme giriş)",
    ];
    if (creditApplied > 0.0001) {
      noteBits.push(`avans ${creditApplied.toFixed(2)} EUR düşüldü`);
    }

    let sale;
    try {
      sale = await Sale.create({
        partyId: data.partyId,
        date,
        lines: [],
        totalRevenue: amount,
        totalNet: amount,
        totalCogs: 0,
        invoiced: false,
        isOpening: true,
        paidAmount: roundMoney(creditApplied + appliedCash),
        note: noteBits.join(" · "),
      });
    } catch (err) {
      await restoreCustomerCredit(data.partyId, creditApplied);
      throw err;
    }

    if (cash > 0) {
      await Payment.create({
        partyId: data.partyId,
        direction: "receive",
        amount: cash,
        method: data.paymentMethod ?? "cash",
        date: data.paymentDate ? toUtcNoon(data.paymentDate) : date,
        saleId: sale._id,
        note:
          excess > 0.0001
            ? `Açılış alacağı tahsilatı · fazla ${excess.toFixed(2)} EUR`
            : "Açılış alacağı tahsilatı",
      });
    }

    if (excess > 0.0001) {
      await settleCustomerExcess(data.partyId, excess, String(sale._id));
    }

    return NextResponse.json(sale, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
