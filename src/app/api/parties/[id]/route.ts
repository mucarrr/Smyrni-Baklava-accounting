import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import { Party, PARTY_TYPES, activePartyNameTaken } from "@/lib/models/Party";
import { cleanPartyName } from "@/lib/party-name";
import { formatEur } from "@/lib/utils";
import { logDeletion, logUpdate } from "@/lib/activity-log";

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  type: z.enum(PARTY_TYPES).optional(),
  code: z.string().optional(),
  customerCode: z.string().optional(),
  notes: z.string().optional(),
  salaryAmount: z.number().min(0).optional(),
  owned: z.boolean().optional(),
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
  const existing = await Party.findById(id);
  if (!existing) {
    return NextResponse.json({ error: "Cari bulunamadı" }, { status: 404 });
  }

  const data = parsed.data;
  const prevName = existing.name;
  const prevSalary = existing.salaryAmount ?? 0;
  if (data.name !== undefined) {
    const name = cleanPartyName(data.name);
    if (!name) {
      return NextResponse.json({ error: "Ad zorunlu" }, { status: 400 });
    }
    const taken = await activePartyNameTaken(name, id);
    if (taken) {
      return NextResponse.json(
        { error: `Bu isimde cari zaten var: ${taken}` },
        { status: 409 }
      );
    }
    existing.name = name;
  }
  if (data.type !== undefined) existing.type = data.type;
  if (data.code !== undefined) existing.code = data.code;
  if (data.customerCode !== undefined) existing.customerCode = data.customerCode;
  if (data.notes !== undefined) existing.notes = data.notes;
  if (data.active !== undefined) existing.active = data.active;

  const nextType = data.type ?? existing.type;
  if (nextType === "staff") {
    if (data.salaryAmount !== undefined) {
      existing.salaryAmount = data.salaryAmount;
    }
  } else {
    existing.salaryAmount = 0;
  }

  if (nextType === "store") {
    if (data.owned !== undefined) existing.owned = data.owned;
  } else {
    existing.owned = false;
  }

  await existing.save();
  const bits: string[] = [];
  if (existing.name !== prevName) bits.push(`${prevName} → ${existing.name}`);
  if (Math.abs((existing.salaryAmount ?? 0) - prevSalary) > 0.009) {
    bits.push(
      `maaş ${formatEur(prevSalary)} → ${formatEur(existing.salaryAmount ?? 0)}`
    );
  }
  await logUpdate({
    entityKind: "party",
    title: existing.name,
    detail: bits.join(" · ") || "cari",
    amount:
      existing.type === "staff" ? existing.salaryAmount ?? null : null,
    href: "/cari",
  });
  return NextResponse.json(existing);
}

/** Soft delete — alım/ödeme referansları bozulmasın */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const { id } = await params;
  await connectDb();
  const existing = await Party.findById(id).lean();
  if (!existing) {
    return NextResponse.json({ error: "Cari bulunamadı" }, { status: 404 });
  }
  await logDeletion({
    entityKind: "party",
    title: existing.name,
    detail: existing.type || "cari",
    href: "/cari",
  });
  const item = await Party.findByIdAndUpdate(
    id,
    { active: false },
    { new: true }
  ).lean();
  if (!item) {
    return NextResponse.json({ error: "Cari bulunamadı" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
