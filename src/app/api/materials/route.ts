import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import {
  Material,
  MATERIAL_CATEGORIES,
  MATERIAL_UNITS,
  normalizeMaterialCategory,
} from "@/lib/models/Material";

const createSchema = z.object({
  name: z.string().min(1),
  code: z.string().trim().optional(),
  unit: z.enum(MATERIAL_UNITS),
  category: z.enum(MATERIAL_CATEGORIES).optional(),
  vatRate: z.union([z.literal(0), z.literal(0.13), z.literal(0.24)]).optional(),
  notes: z.string().optional(),
});

export async function GET() {
  const { session, error } = await requireSession();
  if (error) return error;

  await connectDb();
  const viewer = session?.user?.role === "viewer";
  const items = await Material.find({ active: true }).sort({ name: 1 });
  const out = [];
  for (const m of items) {
    const normalized = normalizeMaterialCategory(m.category);
    if (m.category !== normalized && !viewer) {
      m.category = normalized;
      await m.save();
    }
    out.push({ ...m.toObject(), category: normalized });
  }
  return NextResponse.json(out);
}

export async function POST(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const body = await req.json();
  const parsed = createSchema.safeParse({
    ...body,
    category: body.category
      ? normalizeMaterialCategory(body.category)
      : undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  await connectDb();
  const item = await Material.create({
    ...parsed.data,
    category: normalizeMaterialCategory(parsed.data.category ?? "BAKLAVA"),
  });
  return NextResponse.json(item, { status: 201 });
}
