import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import {
  RecurringExpense,
  RECURRING_FIXED_CATEGORIES,
} from "@/lib/models/RecurringExpense";
import { Expense, EXPENSE_METHODS } from "@/lib/models/Payment";
import { formatEur } from "@/lib/utils";
import { logDeletion, logUpdate } from "@/lib/activity-log";

const updateSchema = z.object({
  category: z.enum(RECURRING_FIXED_CATEGORIES).optional(),
  description: z.string().optional(),
  amountNet: z.number().positive().optional(),
  vatRate: z
    .union([z.literal(0), z.literal(0.13), z.literal(0.24)])
    .optional(),
  method: z.enum(EXPENSE_METHODS).optional(),
  active: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const { id } = await params;
  const parsed = updateSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  await connectDb();
  const before = await RecurringExpense.findById(id).lean();
  if (!before) {
    return NextResponse.json({ error: "Şablon bulunamadı" }, { status: 404 });
  }
  const item = await RecurringExpense.findByIdAndUpdate(id, parsed.data, {
    new: true,
  }).lean();
  if (!item) {
    return NextResponse.json({ error: "Şablon bulunamadı" }, { status: 404 });
  }
  if (parsed.data.amountNet !== undefined) {
    await Expense.updateMany(
      {
        recurringKey: `recurring:${id}`,
        isOpening: { $ne: true },
        paidAmount: { $lte: 0.0001 },
      },
      { $set: { amountNet: parsed.data.amountNet } }
    );
  }
  const prevAmt = before.amountNet ?? 0;
  const nextAmt = item.amountNet ?? 0;
  await logUpdate({
    entityKind: "expense",
    title: item.category || "Sabit gider",
    detail:
      Math.abs(prevAmt - nextAmt) > 0.009
        ? `${formatEur(prevAmt)} → ${formatEur(nextAmt)}`
        : item.description || "şablon",
    amount: nextAmt,
    href: "/giderler",
  });
  return NextResponse.json(item);
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const { id } = await params;
  await connectDb();
  const existing = await RecurringExpense.findById(id).lean();
  if (!existing) {
    return NextResponse.json({ error: "Şablon bulunamadı" }, { status: 404 });
  }
  await logDeletion({
    entityKind: "expense",
    title: existing.category || "Gider şablonu",
    detail: existing.description || "aylık otomatik şablon kapatıldı",
    amount: existing.amountNet ?? null,
    href: "/giderler",
  });
  const item = await RecurringExpense.findByIdAndUpdate(
    id,
    { active: false },
    { new: true }
  ).lean();
  if (!item) {
    return NextResponse.json({ error: "Şablon bulunamadı" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
