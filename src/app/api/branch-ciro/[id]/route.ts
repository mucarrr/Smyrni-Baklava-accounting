import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import { BranchCiro } from "@/lib/models/BranchCiro";
import { Payment } from "@/lib/models/Payment";
import { reverseReceiveAllocations } from "@/lib/customer-credit";
import "@/lib/models/register";

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const { id } = await params;
  try {
    await connectDb();
    const row = await BranchCiro.findById(id);
    if (!row) {
      return NextResponse.json({ error: "Kayıt yok" }, { status: 404 });
    }

    const allocations = (row.appliedAllocations ?? []).map(
      (a: { saleId?: unknown; amount?: number }) => ({
        saleId: String(a.saleId),
        amount: a.amount ?? 0,
      })
    );
    await reverseReceiveAllocations(
      String(row.partyId),
      allocations,
      row.creditAdded ?? 0
    );

    const payIds = [row.cashPaymentId, row.bankPaymentId].filter(Boolean);
    if (payIds.length) {
      await Payment.deleteMany({ _id: { $in: payIds } });
    }
    await BranchCiro.findByIdAndDelete(id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
