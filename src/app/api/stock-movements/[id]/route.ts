import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import { updateOpeningMovement } from "@/lib/stock";
import { StockMovement } from "@/lib/models/StockMovement";
import { Material } from "@/lib/models/Material";
import { formatEur, formatQty } from "@/lib/utils";
import { logUpdate } from "@/lib/activity-log";

const patchSchema = z.object({
  date: z.string().min(1),
  qty: z.number().positive(),
  unitPrice: z.number().min(0),
  code: z.string().optional(),
  expiryDate: z.string().optional().nullable(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const { id } = await params;
  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    await connectDb();
    const before = await StockMovement.findById(id).lean();
    const { date, expiryDate, ...rest } = parsed.data;
    const movement = await updateOpeningMovement(id, {
      ...rest,
      date: new Date(date.includes("T") ? date : `${date}T12:00:00.000Z`),
      expiryDate:
        expiryDate === null || expiryDate === ""
          ? null
          : expiryDate
            ? new Date(
                expiryDate.includes("T")
                  ? expiryDate
                  : `${expiryDate}T12:00:00.000Z`
              )
            : undefined,
    });
    const material = before
      ? await Material.findById(before.materialId).select("name unit").lean()
      : null;
    const unit = material?.unit || "";
    await logUpdate({
      entityKind: "stock",
      title: material?.name || "Stok",
      detail: before
        ? `${formatQty(before.qty, unit)} → ${formatQty(movement.qty, unit)} · ${formatEur(before.unitPrice ?? 0)} → ${formatEur(movement.unitPrice ?? 0)}`
        : "stok satırı",
      href: "/stok",
      entityDate: movement.date,
    });
    return NextResponse.json(movement);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
