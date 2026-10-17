import { NextResponse } from "next/server";
import { Types } from "mongoose";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import { Payment } from "@/lib/models/Payment";
import { roundMoney } from "@/lib/vat";
import { formatEur } from "@/lib/utils";
import { logDeletion, logUpdate } from "@/lib/activity-log";

const updateSchema = z.object({
  direction: z.enum(["pay", "receive"]),
  amount: z.number().positive(),
  method: z.enum(["cash", "bank"]),
  date: z.string().min(1),
  note: z.string().optional(),
});

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

function isManualPayment(item: {
  isOpening?: boolean;
  purchaseId?: unknown;
  expenseId?: unknown;
  saleId?: unknown;
  salaryAdvance?: boolean;
}) {
  return (
    !item.isOpening &&
    !item.salaryAdvance &&
    !item.purchaseId &&
    !item.expenseId &&
    !item.saleId
  );
}

async function loadManual(id: string) {
  if (!Types.ObjectId.isValid(id)) return { error: "Geçersiz id", status: 400 };
  await connectDb();
  const item = await Payment.findById(id);
  if (!item || !isManualPayment(item)) {
    return {
      error: "Sadece manuel kasa hareketi düzenlenir",
      status: 404,
    };
  }
  return { item };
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

  try {
    const loaded = await loadManual(id);
    if (!loaded.item) {
      return NextResponse.json(
        { error: loaded.error },
        { status: loaded.status }
      );
    }
    const item = loaded.item;
    const data = parsed.data;
    const prevAmount = roundMoney(item.amount ?? 0);
    const nextAmount = roundMoney(data.amount);
    const nextNote =
      data.note?.trim() ||
      (data.direction === "receive" ? "Kasa tahsilat" : "Kasa ödeme");

    item.direction = data.direction;
    item.amount = nextAmount;
    item.method = data.method;
    item.date = toUtcNoon(data.date);
    item.note = nextNote;
    await item.save();

    await logUpdate({
      entityKind: "payment",
      title: nextNote,
      detail: `${formatEur(prevAmount)} → ${formatEur(nextAmount)}`,
      amount: nextAmount,
      href: "/kasa",
      entityDate: item.date,
    });

    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const { id } = await params;
  try {
    const loaded = await loadManual(id);
    if (!loaded.item) {
      return NextResponse.json(
        { error: loaded.error },
        { status: loaded.status }
      );
    }
    const item = loaded.item;
    await logDeletion({
      entityKind: "payment",
      title: item.note || "Manuel kasa",
      detail: item.direction === "receive" ? "gelir" : "gider",
      amount: item.amount ?? 0,
      href: "/kasa",
      entityDate: item.date,
    });
    await Payment.deleteOne({ _id: id });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
