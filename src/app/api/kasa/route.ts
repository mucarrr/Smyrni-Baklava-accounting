import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession, requireWriteSession } from "@/lib/api";
import { Payment } from "@/lib/models/Payment";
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

type LeanPayment = {
  _id: unknown;
  amount?: number;
  method?: string;
  direction?: string;
  date: Date;
  note?: string;
  isOpening?: boolean;
  partyId?: unknown;
  purchaseId?: unknown;
  expenseId?: unknown;
  saleId?: unknown;
  salaryAdvance?: boolean;
};

function signedCash(p: LeanPayment) {
  const amount = roundMoney(p.amount ?? 0);
  const method = p.method === "bank" ? "bank" : "cash";
  const direction = p.direction === "receive" ? "receive" : "pay";
  const sign = direction === "receive" ? 1 : -1;
  return {
    cash: method === "cash" ? sign * amount : 0,
    bank: method === "bank" ? sign * amount : 0,
  };
}

/** Ay bazında kasa: gelir / gider × nakit / banka + açılış / bakiye */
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

  const [before, payments] = await Promise.all([
    Payment.find({ date: { $lt: start } }).lean() as Promise<LeanPayment[]>,
    Payment.find({ date: { $gte: start, $lt: end } })
      .sort({ date: 1, createdAt: 1 })
      .populate("partyId", "name")
      .populate("purchaseId", "invoiceNo")
      .populate("expenseId", "category description")
      .populate("saleId", "_id totalRevenue totalNet")
      .lean() as Promise<LeanPayment[]>,
  ]);

  let openingNakit = 0;
  let openingBanka = 0;
  for (const p of before) {
    const s = signedCash(p);
    openingNakit = roundMoney(openingNakit + s.cash);
    openingBanka = roundMoney(openingBanka + s.bank);
  }

  type Row = {
    id: string;
    date: string;
    note: string;
    direction: "pay" | "receive";
    method: "cash" | "bank";
    amount: number;
    isOpening: boolean;
    manual: boolean;
    rawNote: string;
    gelirNakit: number;
    gelirBanka: number;
    giderNakit: number;
    giderBanka: number;
  };

  const rows: Row[] = payments.map((p) => {
    const amount = roundMoney(p.amount ?? 0);
    const method = (p.method === "bank" ? "bank" : "cash") as "cash" | "bank";
    const direction = p.direction === "receive" ? "receive" : "pay";
    const isOpening = Boolean(p.isOpening);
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

    const rawNote = (p.note || "").trim();
    const manual =
      !isOpening &&
      !p.salaryAdvance &&
      !p.purchaseId &&
      !p.expenseId &&
      !p.saleId;
    let note = rawNote;
    if (!note) {
      if (isOpening) {
        note =
          method === "bank"
            ? "Açılış bakiyesi (banka)"
            : "Açılış bakiyesi (nakit)";
      } else if (expense) {
        note = `Gider · ${expense.category ?? ""}`;
      } else if (purchase) {
        note = `Alım ödemesi${purchase ? ` · ${purchase}` : ""}`;
      } else if (direction === "receive") {
        note = "Tahsilat";
      } else {
        note = "Ödeme";
      }
    }
    const expenseDesc = (expense?.description || "").trim();
    if (
      expenseDesc &&
      !note
        .toLocaleLowerCase("tr-TR")
        .split("·")
        .some((part) => part.trim() === expenseDesc.toLocaleLowerCase("tr-TR"))
    ) {
      note = note ? `${note} · ${expenseDesc}` : expenseDesc;
    }
    if (party) note = `${note} · ${party}`;

    const asGelir = direction === "receive" && !isOpening;
    const asGider = direction === "pay";

    return {
      id: String(p._id),
      date: new Date(p.date).toISOString(),
      note,
      direction,
      method,
      amount,
      isOpening,
      manual,
      rawNote,
      gelirNakit: asGelir && method === "cash" ? amount : 0,
      gelirBanka: asGelir && method === "bank" ? amount : 0,
      giderNakit: asGider && method === "cash" ? amount : 0,
      giderBanka: asGider && method === "bank" ? amount : 0,
    };
  });

  const periodOpeningNakit = roundMoney(
    payments
      .filter((p) => p.isOpening && p.method !== "bank")
      .reduce((s, p) => s + roundMoney(p.amount ?? 0), 0)
  );
  const periodOpeningBanka = roundMoney(
    payments
      .filter((p) => p.isOpening && p.method === "bank")
      .reduce((s, p) => s + roundMoney(p.amount ?? 0), 0)
  );

  const totals = {
    gelirNakit: roundMoney(rows.reduce((s, r) => s + r.gelirNakit, 0)),
    gelirBanka: roundMoney(rows.reduce((s, r) => s + r.gelirBanka, 0)),
    giderNakit: roundMoney(rows.reduce((s, r) => s + r.giderNakit, 0)),
    giderBanka: roundMoney(rows.reduce((s, r) => s + r.giderBanka, 0)),
  };
  const gelirToplam = roundMoney(totals.gelirNakit + totals.gelirBanka);
  const giderToplam = roundMoney(totals.giderNakit + totals.giderBanka);
  const netNakit = roundMoney(totals.gelirNakit - totals.giderNakit);
  const netBanka = roundMoney(totals.gelirBanka - totals.giderBanka);

  const baslangicNakit = openingNakit;
  const baslangicBanka = openingBanka;
  const kapanisNakit = roundMoney(
    baslangicNakit + periodOpeningNakit + netNakit
  );
  const kapanisBanka = roundMoney(
    baslangicBanka + periodOpeningBanka + netBanka
  );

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
      netNakit,
      netBanka,
      net: roundMoney(gelirToplam - giderToplam),
      baslangicNakit,
      baslangicBanka,
      acilisNakit: periodOpeningNakit,
      acilisBanka: periodOpeningBanka,
      kapanisNakit,
      kapanisBanka,
      kapanis: roundMoney(kapanisNakit + kapanisBanka),
    },
  });
}

/** Manuel kasa hareketi (gelir veya gider) */
export async function POST(req: Request) {
  const { error } = await requireWriteSession();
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
    isOpening: false,
  });

  return NextResponse.json(item, { status: 201 });
}
