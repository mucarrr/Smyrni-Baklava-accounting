import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import {
  deleteConsumeMovement,
  updateConsumeMovement,
  updateOpeningMovement,
} from "@/lib/stock";
import { StockMovement } from "@/lib/models/StockMovement";
import { Material } from "@/lib/models/Material";
import { formatEur, formatQty } from "@/lib/utils";
import { logDeletion, logUpdate } from "@/lib/activity-log";

const openingPatchSchema = z.object({
  date: z.string().min(1),
  qty: z.number().positive(),
  unitPrice: z.number().min(0),
  code: z.string().optional(),
  expiryDate: z.string().optional().nullable(),
});

const consumePatchSchema = z.object({
  date: z.string().min(1),
  qty: z.number().positive(),
});

function toUtcNoon(dateStr: string) {
  if (/^\d{4}-\d{2}$/.test(dateStr)) {
    return new Date(`${dateStr}-15T12:00:00.000Z`);
  }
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
  const body = await req.json();

  try {
    await connectDb();
    const before = await StockMovement.findById(id).lean();
    if (!before) {
      return NextResponse.json({ error: "Hareket bulunamadı" }, { status: 404 });
    }

    if (before.type === "consume") {
      const parsed = consumePatchSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.flatten() },
          { status: 400 }
        );
      }
      const movement = await updateConsumeMovement(id, {
        date: toUtcNoon(parsed.data.date),
        qty: parsed.data.qty,
      });
      const material = await Material.findById(before.materialId)
        .select("name unit")
        .lean();
      const unit = material?.unit || "";
      await logUpdate({
        entityKind: "stock",
        title: material?.name || "Stok",
        detail: `kullanım ${formatQty(Math.abs(before.qty), unit)} → ${formatQty(Math.abs(movement.qty), unit)}`,
        href: "/stok",
        entityDate: movement.date,
      });
      return NextResponse.json(movement);
    }

    const parsed = openingPatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const { date, expiryDate, ...rest } = parsed.data;
    const movement = await updateOpeningMovement(id, {
      ...rest,
      date: toUtcNoon(date),
      expiryDate:
        expiryDate === null || expiryDate === ""
          ? null
          : expiryDate
            ? toUtcNoon(expiryDate)
            : undefined,
    });
    const material = await Material.findById(before.materialId)
      .select("name unit")
      .lean();
    const unit = material?.unit || "";
    await logUpdate({
      entityKind: "stock",
      title: material?.name || "Stok",
      detail: `${formatQty(before.qty, unit)} → ${formatQty(movement.qty, unit)} · ${formatEur(before.unitPrice ?? 0)} → ${formatEur(movement.unitPrice ?? 0)}`,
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

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const { id } = await params;
  try {
    await connectDb();
    const before = await StockMovement.findById(id).lean();
    if (!before) {
      return NextResponse.json({ error: "Hareket bulunamadı" }, { status: 404 });
    }
    if (before.type !== "consume") {
      return NextResponse.json(
        { error: "Sadece kullanım satırı silinebilir" },
        { status: 400 }
      );
    }
    const deleted = await deleteConsumeMovement(id);
    const material = await Material.findById(before.materialId)
      .select("name unit")
      .lean();
    const unit = material?.unit || "";
    await logDeletion({
      entityKind: "stock",
      title: material?.name || "Stok",
      detail: `kullanım ${formatQty(Math.abs(before.qty), unit)} geri alındı`,
      href: "/stok",
      entityDate: before.date,
    });
    return NextResponse.json({ ok: true, deleted });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
