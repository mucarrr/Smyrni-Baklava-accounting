import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Payment } from "@/lib/models/Payment";
import { Party } from "@/lib/models/Party";
import { Purchase } from "@/lib/models/Purchase";
import { Sale } from "@/lib/models/Sale";
import { roundMoney } from "@/lib/vat";
import { currentMonthInput } from "@/lib/utils";

function monthBounds(month: string) {
  const [y, m] = month.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));
  return { start, end, y, m };
}

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

const createSchema = z.object({
  direction: z.enum(["pay", "receive"]),
  amount: z.number().positive(),
  method: z.enum(["cash", "bank"]),
  date: z.string().min(1),
  note: z.string().optional(),
  partyId: z.string().optional(),
});

/** Ay bazında kasa: gelir / gider × nakit / banka */
export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const month =
    new URL(req.url).searchParams.get("month") || currentMonthInput();
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: "month=yyyy-MM" }, { status: 400 });
  }

  const { start, end } = monthBounds(month);
  await connectDb();

  const payments = await Payment.find({
    date: { $gte: start, $lt: end },
  })
    .sort({ date: 1, createdAt: 1 })
    .populate("partyId", "name")
    .populate("purchaseId", "invoiceNo")
    .populate("expenseId", "category description")
    .populate("saleId")
    .lean();

  type Row = {
    id: string;
    date: string;
    note: string;
    direction: "pay" | "receive";
    method: "cash" | "bank";
    amount: number;
    gelirNakit: number;
    gelirBanka: number;
    giderNakit: number;
    giderBanka: number;
  };

  const rows: Row[] = payments.map((p) => {
    const amount = roundMoney(p.amount ?? 0);
    const method = (p.method === "bank" ? "bank" : "cash") as "cash" | "bank";
    const direction = p.direction === "receive" ? "receive" : "pay";
    const party =
      p.partyId && typeof p.partyId === "object" && "name" in p.partyId
        ? String((p.partyId as { name?: string }).name ?? "")
        : "";
    const purchase =
      p.purchaseId &&
      typeof p.purchaseId === "object" &&
      "invoiceNo" in p.purchaseId
        ? String((p.purchaseId as { invoiceNo?: string }).invoiceNo ?? "")
        : "";
    const expense =
      p.expenseId && typeof p.expenseId === "object"
        ? (p.expenseId as { category?: string; description?: string })
        : null;

    let note = (p.note || "").trim();
    if (!note) {
      if (expense) {
        note = `Gider · ${expense.category ?? ""}${expense.description ? ` · ${expense.description}` : ""}`;
      } else if (purchase) {
        note = `Alım ödemesi${purchase ? ` · ${purchase}` : ""}`;
      } else if (direction === "receive") {
        note = "Tahsilat";
      } else {
        note = "Ödeme";
      }
    }
    if (party) note = `${note} · ${party}`;

    return {
      id: String(p._id),
      date: new Date(p.date).toISOString(),
      note,
      direction,
      method,
      amount,
      gelirNakit: direction === "receive" && method === "cash" ? amount : 0,
      gelirBanka: direction === "receive" && method === "bank" ? amount : 0,
      giderNakit: direction === "pay" && method === "cash" ? amount : 0,
      giderBanka: direction === "pay" && method === "bank" ? amount : 0,
    };
  });

  const totals = {
    gelirNakit: roundMoney(rows.reduce((s, r) => s + r.gelirNakit, 0)),
    gelirBanka: roundMoney(rows.reduce((s, r) => s + r.gelirBanka, 0)),
    giderNakit: roundMoney(rows.reduce((s, r) => s + r.giderNakit, 0)),
    giderBanka: roundMoney(rows.reduce((s, r) => s + r.giderBanka, 0)),
  };
  const gelirToplam = roundMoney(totals.gelirNakit + totals.gelirBanka);
  const giderToplam = roundMoney(totals.giderNakit + totals.giderBanka);

  const label = start.toLocaleDateString("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  return NextResponse.json({
    month,
    label,
    rows,
    totals: {
      ...totals,
      gelirToplam,
      giderToplam,
      netNakit: roundMoney(totals.gelirNakit - totals.giderNakit),
      netBanka: roundMoney(totals.gelirBanka - totals.giderBanka),
      net: roundMoney(gelirToplam - giderToplam),
    },
  });
}

/** Manuel kasa hareketi (gelir veya gider) */
export async function POST(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const parsed = createSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const data = parsed.data;
  await connectDb();
  const item = await Payment.create({
    direction: data.direction,
    amount: roundMoney(data.amount),
    method: data.method,
    date: toUtcNoon(data.date),
    note:
      data.note?.trim() ||
      (data.direction === "receive" ? "Kasa tahsilat" : "Kasa ödeme"),
    partyId: data.partyId || undefined,
  });

  return NextResponse.json(item, { status: 201 });
}
