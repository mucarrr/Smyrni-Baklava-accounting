import { Expense } from "@/lib/models/Payment";
import { RecurringExpense } from "@/lib/models/RecurringExpense";
import { Party } from "@/lib/models/Party";

export async function applyRecurringForMonth(month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new Error("month=yyyy-MM gerekli");
  }

  const [y, m] = month.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));
  const expenseDate = new Date(Date.UTC(y, m - 1, 1, 12, 0, 0, 0));

  const monthLabel = start.toLocaleDateString("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  const existing = await Expense.find({
    date: { $gte: start, $lt: end },
    recurringKey: { $ne: "" },
  })
    .select("recurringKey")
    .lean();
  const existingKeys = new Set(
    existing.map((e) => e.recurringKey).filter(Boolean)
  );

  const templates = await RecurringExpense.find({ active: true }).lean();
  const staff = await Party.find({
    type: "staff",
    active: true,
    salaryAmount: { $gt: 0 },
  }).lean();

  const created: { category: string; description: string; amountNet: number }[] =
    [];
  const skipped: string[] = [];

  for (const t of templates) {
    const key = `recurring:${String(t._id)}`;
    if (existingKeys.has(key)) {
      skipped.push(`${t.category} (${t.description || "şablon"})`);
      continue;
    }
    const desc =
      (t.description || "").trim() || `${t.category} — ${monthLabel}`;
    await Expense.create({
      kind: "isletme",
      category: t.category,
      description: desc,
      amountNet: t.amountNet,
      vatRate: t.vatRate ?? 0,
      date: expenseDate,
      method: t.method ?? "bank",
      paidAmount: 0,
      recurringKey: key,
    });
    existingKeys.add(key);
    created.push({
      category: t.category,
      description: desc,
      amountNet: t.amountNet,
    });
  }

  for (const p of staff) {
    const key = `salary:${String(p._id)}`;
    if (existingKeys.has(key)) {
      skipped.push(`maaş · ${p.name}`);
      continue;
    }
    const desc = `${p.name} — ${monthLabel}`;
    const amount = p.salaryAmount ?? 0;
    await Expense.create({
      kind: "isletme",
      category: "maaş",
      description: desc,
      amountNet: amount,
      vatRate: 0,
      date: expenseDate,
      method: "bank",
      partyId: p._id,
      paidAmount: 0,
      recurringKey: key,
    });
    existingKeys.add(key);
    created.push({
      category: "maaş",
      description: desc,
      amountNet: amount,
    });
  }

  return {
    month,
    label: monthLabel,
    createdCount: created.length,
    skippedCount: skipped.length,
    created,
    skipped,
  };
}
