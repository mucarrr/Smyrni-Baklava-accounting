import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Party, PARTY_TYPES } from "@/lib/models/Party";

const schema = z.object({
  name: z.string().min(1),
  type: z.enum(PARTY_TYPES),
  code: z.string().optional(),
  customerCode: z.string().optional(),
  notes: z.string().optional(),
  salaryAmount: z.number().min(0).optional(),
});

export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const typeParam = new URL(req.url).searchParams.get("type");
  await connectDb();
  const types = typeParam
    ? typeParam
        .split(",")
        .map((t) => t.trim())
        .filter((t) => (PARTY_TYPES as readonly string[]).includes(t))
    : [];
  const filter =
    types.length === 1
      ? { type: types[0], active: true }
      : types.length > 1
        ? { type: { $in: types }, active: true }
        : { active: true };
  const items = await Party.find(filter).sort({ type: 1, name: 1 }).lean();
  return NextResponse.json(items);
}

export async function POST(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const data = parsed.data;

  await connectDb();
  const item = await Party.create({
    name: data.name,
    type: data.type,
    code: data.code ?? "",
    customerCode: data.customerCode ?? "",
    notes: data.notes ?? "",
    salaryAmount: data.type === "staff" ? (data.salaryAmount ?? 0) : 0,
  });
  return NextResponse.json(item, { status: 201 });
}
