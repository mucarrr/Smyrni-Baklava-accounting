import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession, requireWriteSession } from "@/lib/api";
import { RecurringExpense } from "@/lib/models/RecurringExpense";
import { EXPENSE_METHODS } from "@/lib/models/Payment";
import { Party } from "@/lib/models/Party";

const NO_RECURRING = new Set(["elektrik", "su", "doğalgaz", "maaş"]);

const schema = z.object({
  category: z.string().trim().min(1).max(80),
  description: z.string().optional(),
  amountNet: z.number().positive(),
  vatRate: z.union([z.literal(0), z.literal(0.13), z.literal(0.24)]),
  method: z.enum(EXPENSE_METHODS).optional(),
  active: z.boolean().optional(),
});

export async function GET() {
  const { error } = await requireSession();
  if (error) return error;

  await connectDb();
  const [items, staff] = await Promise.all([
    RecurringExpense.find({ active: true })
      .sort({ category: 1, createdAt: 1 })
      .lean(),
    Party.find({
      type: "staff",
      active: true,
      salaryAmount: { $gt: 0 },
    })
      .sort({ name: 1 })
      .lean(),
  ]);

  const templates = items.map((t) => ({
    ...t,
    source: "template" as const,
  }));
  const salaries = staff.map((p) => ({
    _id: `salary:${String(p._id)}`,
    category: (p.name || "").trim() || "personel",
    description:
      (p.salaryCredit ?? 0) > 0.0001
        ? `personel maaşı · avans ${(p.salaryCredit ?? 0).toFixed(2)} EUR sonraki maaştan düşecek`
        : "personel maaşı",
    amountNet: p.salaryAmount ?? 0,
    salaryCredit: p.salaryCredit ?? 0,
    vatRate: 0,
    method: "bank",
    active: true,
    source: "salary" as const,
  }));

  const rows = [...templates, ...salaries].sort((a, b) =>
    a.category.localeCompare(b.category, "tr")
  );
  return NextResponse.json(rows);
}

export async function POST(req: Request) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const data = parsed.data;
  if (NO_RECURRING.has(data.category.toLowerCase())) {
    return NextResponse.json(
      {
        error:
          "Bu kategori için aylık otomatik yok (elektrik / su / doğalgaz / maaş elle girilir)",
      },
      { status: 400 }
    );
  }

  await connectDb();
  const item = await RecurringExpense.create({
    category: data.category,
    description: data.description ?? "",
    amountNet: data.amountNet,
    vatRate: data.vatRate,
    method: data.method ?? "bank",
    active: data.active ?? true,
  });
  return NextResponse.json(item, { status: 201 });
}
