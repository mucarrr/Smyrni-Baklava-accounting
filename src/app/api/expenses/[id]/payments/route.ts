import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession, requireWriteSession } from "@/lib/api";
import { Expense, Payment } from "@/lib/models/Payment";
import { Party } from "@/lib/models/Party";
import { grossFromNet, roundMoney } from "@/lib/vat";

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

/** Sabit gider borcuna manuel ödeme */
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
    const expense = await Expense.findById(id);
    if (!expense) {
      return NextResponse.json({ error: "Gider bulunamadı" }, { status: 404 });
    }

    const total = grossFromNet(expense.amountNet ?? 0, expense.vatRate ?? 0);
    const amount = roundMoney(parsed.data.amount);
    const remaining = roundMoney(total - (expense.paidAmount ?? 0));
    const salaryKey = String(expense.recurringKey || "");
    const linkedPartyId = salaryKey.startsWith("salary:")
      ? salaryKey.slice("salary:".length)
      : expense.partyId
        ? String(expense.partyId)
        : "";
    const staffParty = linkedPartyId
      ? await Party.findById(linkedPartyId).select("type").lean()
      : null;
    const isSalary = staffParty?.type === "staff";
    if (!isSalary && amount > remaining + 0.0001) {
      throw new Error(
        `Kalan borçtan fazla ödenemez (kalan: ${remaining.toFixed(2)} EUR)`
      );
    }
    if (isSalary && remaining <= 0.0001) {
      throw new Error("Bu maaş borcu kapalı");
    }

    const applied = roundMoney(Math.min(amount, Math.max(remaining, 0)));
    const excess = roundMoney(amount - applied);

    const date = toUtcNoon(parsed.data.date);
    const payment = await Payment.create({
      partyId: expense.partyId || undefined,
      direction: "pay",
      amount,
      method: parsed.data.method ?? expense.method ?? "cash",
      date,
      expenseId: expense._id,
      note:
        parsed.data.note?.trim() ||
        (excess > 0.0001
          ? `Gider ödemesi · ${expense.category} · avans ${excess.toFixed(2)} EUR`
          : `Gider ödemesi · ${expense.category}`),
    });

    expense.paidAmount = roundMoney((expense.paidAmount ?? 0) + applied);
    await expense.save();

    let salaryCredit = 0;
    if (excess > 0.0001) {
      const party = await Party.findByIdAndUpdate(
        linkedPartyId,
        { $inc: { salaryCredit: excess } },
        { new: true }
      );
      if (!party) {
        await Payment.deleteOne({ _id: payment._id });
        expense.paidAmount = roundMoney((expense.paidAmount ?? 0) - applied);
        await expense.save();
        throw new Error("Personel bulunamadı");
      }
      salaryCredit = roundMoney(party.salaryCredit ?? 0);
    }

    const populated = await Expense.findById(expense._id)
      .populate("partyId", "name")
      .lean();

    return NextResponse.json(
      { payment, expense: populated, excess, salaryCredit },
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
  const items = await Payment.find({ expenseId: id, direction: "pay" })
    .sort({ date: -1 })
    .lean();
  return NextResponse.json(items);
}
