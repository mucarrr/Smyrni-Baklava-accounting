import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Party, PARTY_TYPES } from "@/lib/models/Party";

const schema = z.object({
  name: z.string().min(1),
  type: z.enum(PARTY_TYPES),
  code: z.string().optional(),
  notes: z.string().optional(),
});

export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const type = new URL(req.url).searchParams.get("type");
  await connectDb();
  const filter = type ? { type, active: true } : { active: true };
  const items = await Party.find(filter).sort({ name: 1 }).lean();
  return NextResponse.json(items);
}

export async function POST(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  await connectDb();
  const item = await Party.create(parsed.data);
  return NextResponse.json(item, { status: 201 });
}
