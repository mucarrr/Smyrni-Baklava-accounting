import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import {
  Material,
  MATERIAL_CATEGORIES,
  MATERIAL_UNITS,
  normalizeMaterialCategory,
} from "@/lib/models/Material";
import { logUpdate } from "@/lib/activity-log";

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  code: z.string().trim().optional(),
  unit: z.enum(MATERIAL_UNITS).optional(),
  category: z.enum(MATERIAL_CATEGORIES).optional(),
  vatRate: z.union([z.literal(0), z.literal(0.13), z.literal(0.24)]).optional(),
  notes: z.string().optional(),
  active: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const { id } = await params;
  const body = await req.json();
  const parsed = updateSchema.safeParse({
    ...body,
    category:
      body.category !== undefined
        ? normalizeMaterialCategory(body.category)
        : undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  await connectDb();
  const before = await Material.findById(id).lean();
  if (!before) {
    return NextResponse.json({ error: "Hammadde bulunamadı" }, { status: 404 });
  }
  const data = { ...parsed.data };
  if (data.category !== undefined) {
    data.category = normalizeMaterialCategory(data.category);
  }
  const item = await Material.findByIdAndUpdate(id, data, {
    new: true,
  }).lean();
  if (!item) {
    return NextResponse.json({ error: "Hammadde bulunamadı" }, { status: 404 });
  }
  const bits: string[] = [];
  if (data.name !== undefined && data.name !== before.name) {
    bits.push(`${before.name} → ${data.name}`);
  }
  if (data.code !== undefined && (data.code || "") !== (before.code || "")) {
    bits.push(`kod ${before.code || "—"} → ${data.code || "—"}`);
  }
  await logUpdate({
    entityKind: "stock",
    title: item.name,
    detail: bits.join(" · ") || "hammadde",
    href: "/stok",
  });
  return NextResponse.json({
    ...item,
    category: normalizeMaterialCategory(item.category),
  });
}
