import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import {
  Expense,
  Payment,
  EXPENSE_KINDS,
  EXPENSE_METHODS,
} from "@/lib/models/Payment";
import { formatEur } from "@/lib/utils";
import { logDeletion, logUpdate } from "@/lib/activity-log";
import { grossFromNet, roundMoney } from "@/lib/vat";

const updateSchema = z.object({
  kind: z.enum(EXPENSE_KINDS).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  description: z.string().optional(),
  amountNet: z.number().positive().optional(),
  vatRate: z
    .union([z.literal(0), z.literal(0.13), z.literal(0.24)])
    .optional(),
  date: z.string().min(1).optional(),
  method: z.enum(EXPENSE_METHODS).optional(),
  partyId: z.string().nullable().optional(),
  /** Brüt ödenen; kasa Payment kayıtları buna çekilir */
  paidAmount: z.number().min(0).optional(),
});

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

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
  const existing = await Expense.findById(id);
  if (!existing) {
    return NextResponse.json({ error: "Gider bulunamadı" }, { status: 404 });
  }

  const data = parsed.data;
  const prevGross = roundMoney(
    grossFromNet(existing.amountNet ?? 0, existing.vatRate ?? 0)
  );
  const prevPaid = roundMoney(existing.paidAmount ?? 0);
  if (data.kind !== undefined) existing.kind = data.kind;
  if (data.category !== undefined) existing.category = data.category;
  if (data.description !== undefined) existing.description = data.description;
  if (data.amountNet !== undefined) existing.amountNet = data.amountNet;
  if (data.vatRate !== undefined) existing.vatRate = data.vatRate;
  if (data.date !== undefined) existing.date = toUtcNoon(data.date);
  if (data.method !== undefined) existing.method = data.method;
  if (data.partyId !== undefined) {
    existing.set("partyId", data.partyId || null);
  }

  const nextGross = roundMoney(
    grossFromNet(existing.amountNet ?? 0, existing.vatRate ?? 0)
  );
  const nextPaid =
    data.paidAmount !== undefined
      ? roundMoney(data.paidAmount)
      : roundMoney(existing.paidAmount ?? 0);

  if (nextPaid > nextGross + 0.0001) {
    return NextResponse.json(
      {
        error: `Ödenen (${nextPaid.toFixed(2)} EUR) borçtan (${nextGross.toFixed(2)} EUR) büyük olamaz`,
      },
      { status: 400 }
    );
  }

  if (data.paidAmount !== undefined) {
    const existingPays = await Payment.find({
      expenseId: id,
      direction: "pay",
    }).sort({ date: 1, createdAt: 1 });
    const payDate = existingPays[0]?.date ?? existing.date;
    await Payment.deleteMany({ expenseId: id, direction: "pay" });
    if (nextPaid > 0.0001) {
      await Payment.create({
        partyId: existing.partyId || undefined,
        direction: "pay",
        amount: nextPaid,
        method: existing.method === "bank" ? "bank" : "cash",
        date: payDate,
        expenseId: existing._id,
        note: `Gider ödemesi · ${existing.category}`,
      });
    }
    existing.paidAmount = nextPaid;
  }

  await existing.save();
  await logUpdate({
    entityKind: "expense",
    title: existing.category || "Gider",
    detail:
      Math.abs(prevGross - nextGross) > 0.009 ||
      Math.abs(prevPaid - nextPaid) > 0.009
        ? `${formatEur(prevGross)} → ${formatEur(nextGross)}${
            Math.abs(prevPaid - nextPaid) > 0.009
              ? ` · ödenen ${formatEur(prevPaid)} → ${formatEur(nextPaid)}`
              : ""
          }`
        : existing.description || "gider",
    amount: nextGross,
    href: "/giderler",
    entityDate: existing.date,
  });
  const populated = await Expense.findById(existing._id)
    .populate("partyId", "name")
    .lean();
  return NextResponse.json(populated);
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const { id } = await params;
  await connectDb();
  const item = await Expense.findById(id);
  if (!item) {
    return NextResponse.json({ error: "Gider bulunamadı" }, { status: 404 });
  }
  await logDeletion({
    entityKind: "expense",
    title: item.category || "Gider",
    detail: [
      item.isOpening ? "açılış" : "",
      item.description || "",
    ]
      .filter(Boolean)
      .join(" · ") || "sabit gider",
    amount: roundMoney(grossFromNet(item.amountNet ?? 0, item.vatRate ?? 0)),
    href: "/giderler",
    entityDate: item.date,
  });
  await Payment.deleteMany({ expenseId: id });
  await Expense.deleteOne({ _id: id });
  return NextResponse.json({ ok: true });
}
