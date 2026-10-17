import { NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import { Payment } from "@/lib/models/Payment";
import { logDeletion } from "@/lib/activity-log";

/** Açılış kasa kaydı sil */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const { id } = await params;
  if (!Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Geçersiz id" }, { status: 400 });
  }

  try {
    await connectDb();
    const item = await Payment.findById(id);
    if (!item || !item.isOpening) {
      return NextResponse.json(
        { error: "Açılış bakiyesi bulunamadı" },
        { status: 404 }
      );
    }
    await logDeletion({
      entityKind: "payment",
      title:
        item.method === "bank"
          ? "Açılış bakiyesi (banka)"
          : "Açılış bakiyesi (nakit)",
      detail: item.note || "kasa açılış",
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
