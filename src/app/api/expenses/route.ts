import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession, requireWriteSession } from "@/lib/api";
import {
  Expense,
  EXPENSE_KINDS,
  EXPENSE_METHODS,
} from "@/lib/models/Payment";
import { RecurringExpense } from "@/lib/models/RecurringExpense";
import { dueNoonInMonth, istanbulNoon } from "@/lib/expenses-recurring";

/** Elektrik/su/doğalgaz/maaş otomatik aylığa alınmaz */
const NO_RECURRING = new Set(["elektrik", "su", "doğalgaz", "maaş"]);

const schema = z.object({
  kind: z.enum(EXPENSE_KINDS).optional(),
  category: z.string().trim().min(1).max(80),
  description: z.string().optional(),
  amountNet: z.number().positive(),
  vatRate: z.union([z.literal(0), z.literal(0.13), z.literal(0.24)]),
  date: z.string().min(1),
  method: z.enum(EXPENSE_METHODS).optional(),
  partyId: z.string().optional(),
  /** Kendi şube gideri */
  branchPartyId: z.string().optional(),
  /** Girişte işaretlenirse sonraki aylarda otomatik eklenir */
  monthlyRecurring: z.boolean().optional(),
});

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

export async function GET() {
  const { error } = await requireSession();
  if (error) return error;

  await connectDb();
  const items = await Expense.find()
    .sort({ date: -1, createdAt: -1 })
    .limit(200)
    .populate("partyId", "name type")
    .populate("branchPartyId", "name type owned")
    .lean();
  return NextResponse.json(items);
}

export async function POST(req: Request) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const data = parsed.data;

  try {
    await connectDb();

    let recurringKey = "";
    if (data.monthlyRecurring) {
      if (NO_RECURRING.has(data.category.toLowerCase())) {
        throw new Error(
          "Bu kategori için aylık otomatik yok (elektrik / su / doğalgaz / maaş elle girilir)"
        );
      }
      const tpl = await RecurringExpense.create({
        category: data.category,
        description: data.description ?? "",
        amountNet: data.amountNet,
        vatRate: data.vatRate,
        method: data.method ?? "bank",
        dayOfMonth: toUtcNoon(data.date).getUTCDate(),
        active: true,
      });
      recurringKey = `recurring:${String(tpl._id)}`;
    }

    const entered = toUtcNoon(data.date);
    const due = dueNoonInMonth(
      entered.getUTCFullYear(),
      entered.getUTCMonth() + 1,
      entered.getUTCDate()
    );
    const recurringMonth = data.monthlyRecurring
      ? `${due.getUTCFullYear()}-${String(due.getUTCMonth() + 1).padStart(2, "0")}`
      : "";
    if (data.monthlyRecurring && istanbulNoon() < due) {
      return NextResponse.json(
        {
          monthlyRecurring: true,
          deferredUntilDue: true,
          category: data.category,
          amountNet: data.amountNet,
          dayOfMonth: entered.getUTCDate(),
        },
        { status: 201 }
      );
    }

    const item = await Expense.create({
      kind: data.kind ?? "isletme",
      category: data.category,
      description: data.description ?? "",
      amountNet: data.amountNet,
      vatRate: data.vatRate,
      date: data.monthlyRecurring ? due : entered,
      method: data.method ?? "cash",
      partyId: data.partyId || undefined,
      branchPartyId: data.branchPartyId || undefined,
      paidAmount: 0,
      recurringKey,
      recurringMonth,
    });

    const populated = await Expense.findById(item._id)
      .populate("partyId", "name type")
      .populate("branchPartyId", "name type owned")
      .lean();
    return NextResponse.json(
      { ...populated, monthlyRecurring: !!data.monthlyRecurring },
      { status: 201 }
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
