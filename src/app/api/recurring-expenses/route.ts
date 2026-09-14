import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { RecurringExpense } from "@/lib/models/RecurringExpense";
import { EXPENSE_METHODS } from "@/lib/models/Payment";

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
  const items = await RecurringExpense.find({ active: true })
    .sort({ category: 1, createdAt: 1 })
    .lean();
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
