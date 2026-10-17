import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import { Payment } from "@/lib/models/Payment";
import { Party } from "@/lib/models/Party";
import { roundMoney } from "@/lib/vat";

const schema = z.object({
  amount: z.number().positive(),
  date: z.string().min(1),
  method: z.enum(["cash", "bank"]).optional(),
});

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

/** Maaş borcu yokken verilen avans: kasadan çıkar, sonraki maaştan düşülür. */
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
    const party = await Party.findById(id);
    if (!party || party.type !== "staff" || party.active === false) {
      return NextResponse.json({ error: "Personel bulunamadı" }, { status: 404 });
    }

    const amount = roundMoney(parsed.data.amount);
    const name = (party.name || "").trim() || "personel";
    const payment = await Payment.create({
      partyId: party._id,
      direction: "pay",
      amount,
      method: parsed.data.method ?? "bank",
      date: toUtcNoon(parsed.data.date),
      salaryAdvance: true,
      note: `Maaş avansı · ${name}`,
    });

    party.salaryCredit = roundMoney((party.salaryCredit ?? 0) + amount);
    await party.save();

    return NextResponse.json(
      {
        payment,
        excess: amount,
        salaryCredit: roundMoney(party.salaryCredit ?? 0),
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
