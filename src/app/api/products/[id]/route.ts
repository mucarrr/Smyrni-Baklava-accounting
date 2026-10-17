import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import {
  Product,
  PRODUCT_CATEGORIES,
  PRODUCT_UNITS,
  normalizeProductCategory,
} from "@/lib/models/Product";
import { formatEur } from "@/lib/utils";
import { logDeletion, logUpdate } from "@/lib/activity-log";

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  category: z.enum(PRODUCT_CATEGORIES).optional(),
  unit: z.enum(PRODUCT_UNITS).optional(),
  defaultSalePrice: z.number().min(0).optional(),
  vatRate: z
    .union([z.literal(0), z.literal(0.13), z.literal(0.24)])
    .optional(),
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
  const product = await Product.findById(id);
  if (!product) {
    return NextResponse.json({ error: "Ürün bulunamadı" }, { status: 404 });
  }

  const data = parsed.data;
  const prevName = product.name;
  const prevPrice = product.defaultSalePrice ?? 0;
  if (data.name !== undefined) product.name = data.name;
  if (data.category !== undefined) {
    product.category = normalizeProductCategory(data.category);
  }
  if (data.unit !== undefined) product.unit = data.unit;
  if (data.defaultSalePrice !== undefined) {
    product.defaultSalePrice = data.defaultSalePrice;
  }
  if (data.vatRate !== undefined) product.vatRate = data.vatRate;
  if (data.active !== undefined) product.active = data.active;

  await product.save();
  const bits: string[] = [];
  if (product.name !== prevName) bits.push(`${prevName} → ${product.name}`);
  if (Math.abs((product.defaultSalePrice ?? 0) - prevPrice) > 0.009) {
    bits.push(
      `${formatEur(prevPrice)} → ${formatEur(product.defaultSalePrice ?? 0)}`
    );
  }
  await logUpdate({
    entityKind: "product",
    title: product.name,
    detail: bits.join(" · ") || "ürün",
    amount: product.defaultSalePrice ?? null,
    href: "/urunler",
  });
  return NextResponse.json(product);
}

/** Soft delete */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const { id } = await params;
  await connectDb();
  const existing = await Product.findById(id).lean();
  if (!existing) {
    return NextResponse.json({ error: "Ürün bulunamadı" }, { status: 404 });
  }
  await logDeletion({
    entityKind: "product",
    title: existing.name,
    detail: existing.category || "ürün",
    href: "/urunler",
  });
  const item = await Product.findByIdAndUpdate(
    id,
    { active: false },
    { new: true }
  ).lean();
  if (!item) {
    return NextResponse.json({ error: "Ürün bulunamadı" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
