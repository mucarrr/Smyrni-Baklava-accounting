import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import { Party, isReceivablePartyType } from "@/lib/models/Party";
import { Payment } from "@/lib/models/Payment";
import { applyReceiveToOpenSales } from "@/lib/customer-credit";
import { roundMoney } from "@/lib/vat";
import "@/lib/models/register";

const schema = z.object({
  partyId: z.string().min(1),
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

/** Açık alacak yokken (veya ekstra) müşteri avansı — kasa + saleCredit */
export async function POST(req: Request) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    await connectDb();
    const party = await Party.findById(parsed.data.partyId);
    if (!party || party.active === false) {
      return NextResponse.json({ error: "Cari bulunamadı" }, { status: 404 });
    }
    if (!isReceivablePartyType(party.type)) {
      return NextResponse.json(
        { error: "Bu cariye avans / tahsilat girilmez" },
        { status: 400 }
      );
    }

    const amount = roundMoney(parsed.data.amount);
    const date = toUtcNoon(parsed.data.date);
    const note =
      parsed.data.note?.trim() ||
      `Müşteri avansı · ${party.name}`;

    const payment = await Payment.create({
      partyId: party._id,
      direction: "receive",
      amount,
      method: parsed.data.method ?? "cash",
      date,
      note,
    });

    try {
      const settled = await applyReceiveToOpenSales(String(party._id), amount);
      return NextResponse.json(
        {
          payment,
          appliedToDebts: settled.appliedToDebts,
          creditAdded: settled.creditAdded,
          saleCredit: settled.saleCredit,
        },
        { status: 201 }
      );
    } catch (err) {
      await Payment.deleteOne({ _id: payment._id });
      throw err;
    }
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
