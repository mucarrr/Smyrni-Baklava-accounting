import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession, requireWriteSession } from "@/lib/api";
import { Party, PARTY_TYPES, activePartyNameTaken } from "@/lib/models/Party";
import { cleanPartyName } from "@/lib/party-name";

const schema = z.object({
  name: z.string().min(1),
  type: z.enum(PARTY_TYPES),
  code: z.string().optional(),
  customerCode: z.string().optional(),
  notes: z.string().optional(),
  salaryAmount: z.number().min(0).optional(),
  /** Sadece type=store için anlamlı */
  owned: z.boolean().optional(),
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
  const { error } = await requireWriteSession();
  if (error) return error;

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const data = parsed.data;
  const name = cleanPartyName(data.name);
  if (!name) {
    return NextResponse.json({ error: "Ad zorunlu" }, { status: 400 });
  }

  await connectDb();
  const taken = await activePartyNameTaken(name);
  if (taken) {
    return NextResponse.json(
      { error: `Bu isimde cari zaten var: ${taken}` },
      { status: 409 }
    );
  }

  const item = await Party.create({
    name,
    type: data.type,
    code: data.code ?? "",
    customerCode: data.customerCode ?? "",
    notes: data.notes ?? "",
    salaryAmount: data.type === "staff" ? (data.salaryAmount ?? 0) : 0,
    owned: data.type === "store" ? Boolean(data.owned) : false,
  });
  return NextResponse.json(item, { status: 201 });
}
