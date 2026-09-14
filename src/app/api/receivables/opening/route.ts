import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Sale } from "@/lib/models/Sale";
import { Payment } from "@/lib/models/Payment";
import { Party } from "@/lib/models/Party";
import { roundMoney } from "@/lib/vat";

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
  const paid = roundMoney(data.paidAmount ?? 0);
  if (paid > amount + 0.0001) {
    return NextResponse.json(
      { error: "Tahsilat tutarı alacaktan büyük olamaz" },
      { status: 400 }
    );
  }

  try {
    await connectDb();
    const party = await Party.findById(data.partyId).lean();
    if (!party || party.active === false) {
      return NextResponse.json({ error: "Cari bulunamadı" }, { status: 404 });
    }
    const okType =
      party.type === "store" ||
      party.type === "wholesale" ||
      party.type === "wholesale_teo";
    if (!okType) {
      return NextResponse.json(
        { error: "Açılış alacağı yalnızca şube / toptan / toptan TEO için" },
        { status: 400 }
      );
    }

    const date = toUtcNoon(data.date);
    const note =
      (data.note || "").trim() || "Açılış alacağı (sisteme giriş)";

    const sale = await Sale.create({
      partyId: data.partyId,
      date,
      lines: [],
      totalRevenue: amount,
      totalNet: amount,
      totalCogs: 0,
      invoiced: false,
      isOpening: true,
      paidAmount: paid,
      note,
    });

    if (paid > 0) {
      await Payment.create({
        partyId: data.partyId,
        direction: "receive",
        amount: paid,
        method: data.paymentMethod ?? "cash",
        date: data.paymentDate ? toUtcNoon(data.paymentDate) : date,
        saleId: sale._id,
        note: "Açılış alacağı tahsilatı",
      });
    }

    return NextResponse.json(sale, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
