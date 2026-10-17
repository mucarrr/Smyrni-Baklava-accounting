import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession, requireWriteSession } from "@/lib/api";
import {
  Product,
  Recipe,
  PRODUCT_CATEGORIES,
  PRODUCT_UNITS,
  normalizeProductCategory,
} from "@/lib/models/Product";

const productSchema = z.object({
  name: z.string().min(1),
  category: z.enum(PRODUCT_CATEGORIES).optional(),
  unit: z.enum(PRODUCT_UNITS).optional(),
  defaultSalePrice: z.number().min(0).optional(),
  vatRate: z.union([z.literal(0), z.literal(0.13), z.literal(0.24)]).optional(),
});

const recipeSchema = z.object({
  productId: z.string().min(1),
  wastePercent: z.number().min(0).optional(),
  lines: z
    .array(
      z.object({
        materialId: z.string().min(1),
        qty: z.number().positive(),
      })
    )
    .min(1),
});

export async function GET() {
  const { error } = await requireSession();
  if (error) return error;

  await connectDb();
  const products = await Product.find({ active: true }).sort({ name: 1 }).lean();
  const recipes = await Recipe.find().lean();
  return NextResponse.json({
    products: products.map((p) => ({
      ...p,
      category: normalizeProductCategory(p.category),
    })),
    recipes,
  });
}

export async function POST(req: Request) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const body = await req.json();
  await connectDb();

  if (body.kind === "recipe") {
    const parsed = recipeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }
    const recipe = await Recipe.findOneAndUpdate(
      { productId: parsed.data.productId },
      parsed.data,
      { upsert: true, new: true }
    );
    return NextResponse.json(recipe, { status: 201 });
  }

  const parsed = productSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const product = await Product.create({
    ...parsed.data,
    category: normalizeProductCategory(
      parsed.data.category ?? "BAKLAVA"
    ),
  });
  return NextResponse.json(product, { status: 201 });
}
