import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import { Payment } from "@/lib/models/Payment";
import { roundMoney } from "@/lib/vat";

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

const schema = z.object({
  date: z.string().min(1),
  /** Nakit açılış (0 = oluşturma) */
  cashAmount: z.number().min(0).optional(),
  /** Banka açılış (0 = oluşturma) */
  bankAmount: z.number().min(0).optional(),
  note: z.string().optional(),
});

/** Kasa açılış bakiyesi — nakit ve banka ayrı kayıt */
export async function POST(req: Request) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const cash = roundMoney(parsed.data.cashAmount ?? 0);
  const bank = roundMoney(parsed.data.bankAmount ?? 0);
  if (cash <= 0 && bank <= 0) {
    return NextResponse.json(
      { error: "Nakit veya banka tutarı gir" },
      { status: 400 }
    );
  }

  try {
    await connectDb();
    const date = toUtcNoon(parsed.data.date);
    const baseNote = (parsed.data.note || "").trim();
    const created: unknown[] = [];

    if (cash > 0) {
      created.push(
        await Payment.create({
          direction: "receive",
          amount: cash,
          method: "cash",
          date,
          note: baseNote || "Açılış bakiyesi (nakit)",
          isOpening: true,
        })
      );
    }
    if (bank > 0) {
      created.push(
        await Payment.create({
          direction: "receive",
          amount: bank,
          method: "bank",
          date,
          note: baseNote || "Açılış bakiyesi (banka)",
          isOpening: true,
        })
      );
    }

    return NextResponse.json({ created }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
