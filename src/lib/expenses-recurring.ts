import { Expense } from "@/lib/models/Payment";
import { RecurringExpense } from "@/lib/models/RecurringExpense";
import { Party } from "@/lib/models/Party";
import { roundMoney } from "@/lib/vat";

/** Ay içindeki gün; ay kısaysa son güne çekilir. month: 1–12 */
export function dueNoonInMonth(year: number, month: number, dayOfMonth: number) {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(Math.max(dayOfMonth || 1, 1), lastDay);
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0, 0));
}

/** İstanbul takviminde bugün, öğlen UTC */
export function istanbulNoon(d = new Date()) {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
  return new Date(`${day}T12:00:00.000Z`);
}

export async function applyRecurringForMonth(month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new Error("month=yyyy-MM gerekli");
  }

  const [y, m] = month.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));
  /** Maaş vadesi ayın son günü; kasa ancak ödeme kaydıyla düşer */
  const salaryDate = new Date(Date.UTC(y, m, 0, 12, 0, 0, 0));
  const today = istanbulNoon();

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
    const due = dueNoonInMonth(y, m, t.dayOfMonth || 1);
    if (due > today) {
      await Expense.deleteMany({
        recurringKey: key,
        isOpening: { $ne: true },
        date: { $gte: start, $lt: end },
        paidAmount: { $lte: 0.0001 },
      });
      skipped.push(`${t.category} (gün ${due.getUTCDate()})`);
      continue;
    }
    if (existingKeys.has(key)) {
      await Expense.updateMany(
        {
          recurringKey: key,
          isOpening: { $ne: true },
          date: { $gte: start, $lt: end },
          paidAmount: { $lte: 0.0001 },
        },
        { $set: { date: due } }
      );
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
      date: due,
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
    const name = (p.name || "").trim() || "personel";
    const amount = p.salaryAmount ?? 0;
    // Açık borç satırı ayın son gününden önce yazılmaz
    if (salaryDate > istanbulNoon()) {
      await Expense.deleteMany({
        recurringKey: key,
        isOpening: { $ne: true },
        date: { $gte: start, $lt: end },
        paidAmount: { $lte: 0.0001 },
      });
      skipped.push(`maaş · ${name} (ay sonu)`);
      continue;
    }
    await Expense.updateMany(
      { recurringKey: key, isOpening: { $ne: true } },
      { $set: { category: name } }
    );
    await Expense.updateMany(
      {
        recurringKey: key,
        isOpening: { $ne: true },
        date: { $gte: start, $lt: end },
      },
      { $set: { date: salaryDate } }
    );
    if (existingKeys.has(key)) {
      skipped.push(`maaş · ${name}`);
      continue;
    }
    const credit = roundMoney(p.salaryCredit ?? 0);
    let applied = 0;
    if (credit > 0.0001 && amount > 0) {
      applied = roundMoney(Math.min(credit, amount));
      const updated = await Party.findOneAndUpdate(
        { _id: p._id, salaryCredit: { $gte: applied - 0.0001 } },
        { $inc: { salaryCredit: -applied } }
      );
      if (!updated) applied = 0;
    }
    const desc =
      applied > 0.0001
        ? `maaş — ${monthLabel} · avans ${applied.toFixed(2)} EUR düşüldü`
        : `maaş — ${monthLabel}`;
    try {
      await Expense.create({
        kind: "isletme",
        category: name,
        description: desc,
        amountNet: amount,
        vatRate: 0,
        date: salaryDate,
        method: "bank",
        partyId: p._id,
        paidAmount: applied,
        recurringKey: key,
      });
    } catch (err) {
      if (applied > 0.0001) {
        await Party.updateOne(
          { _id: p._id },
          { $inc: { salaryCredit: applied } }
        );
      }
      throw err;
    }
    existingKeys.add(key);
    created.push({
      category: name,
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
