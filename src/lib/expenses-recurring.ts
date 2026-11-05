import { Types } from "mongoose";
import { Expense, Payment } from "@/lib/models/Payment";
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

function isDuplicateKey(err: unknown) {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code: number }).code === 11000
  );
}

function monthKeyFromDate(d: Date) {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

type LeanDup = {
  _id: Types.ObjectId;
  recurringKey?: string;
  recurringMonth?: string;
  paidAmount?: number;
  createdAt?: Date;
};

/** Aynı ay + recurringKey için tek satır bırak; ödemeleri saklanan kayda taşı */
async function dedupeRecurringRows(rows: LeanDup[]) {
  const bySlot = new Map<string, LeanDup[]>();
  for (const r of rows) {
    const key = (r.recurringKey || "").trim();
    if (!key) continue;
    const month =
      (r.recurringMonth || "").trim() ||
      (r.createdAt ? monthKeyFromDate(new Date(r.createdAt)) : "");
    // date-based month preferred — caller should backfill recurringMonth first
    const slot = `${key}::${month || "?"}`;
    const list = bySlot.get(slot) ?? [];
    list.push(r);
    bySlot.set(slot, list);
  }

  for (const list of bySlot.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => {
      const pa = a.paidAmount ?? 0;
      const pb = b.paidAmount ?? 0;
      if (Math.abs(pb - pa) > 0.0001) return pb - pa;
      const ca = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const cb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return ca - cb;
    });
    const keepId = list[0]._id;
    const dropIds = list.slice(1).map((x) => x._id);
    await Payment.updateMany(
      { expenseId: { $in: dropIds } },
      { $set: { expenseId: keepId } }
    );
    await Expense.deleteMany({ _id: { $in: dropIds } });
  }
}

let constraintsReady = false;

/**
 * Mevcut çiftleri temizle + unique index’i kur.
 * connectDb / apply öncesi çağrılır; index duplicate varsa önce dedupe şart.
 */
export async function ensureRecurringExpenseConstraints() {
  if (constraintsReady) return;

  const all = await Expense.find({
    recurringKey: { $gt: "" },
    isOpening: { $ne: true },
  })
    .select("_id recurringKey recurringMonth paidAmount date createdAt")
    .lean();

  const ops: Promise<unknown>[] = [];
  for (const e of all) {
    const fromDate = e.date ? monthKeyFromDate(new Date(e.date)) : "";
    if (fromDate && e.recurringMonth !== fromDate) {
      ops.push(
        Expense.updateOne(
          { _id: e._id },
          { $set: { recurringMonth: fromDate } }
        )
      );
      e.recurringMonth = fromDate;
    }
  }
  if (ops.length) await Promise.all(ops);

  await dedupeRecurringRows(
    all.map((e) => ({
      _id: e._id as Types.ObjectId,
      recurringKey: e.recurringKey,
      recurringMonth: e.recurringMonth,
      paidAmount: e.paidAmount,
      createdAt: e.createdAt as Date | undefined,
    }))
  );

  try {
    await Expense.collection.createIndex(
      { recurringKey: 1, recurringMonth: 1 },
      {
        unique: true,
        name: "recurringKey_recurringMonth_unique",
        partialFilterExpression: {
          recurringKey: { $type: "string", $gt: "" },
          recurringMonth: { $type: "string", $gt: "" },
        },
      }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Index zaten varsa tamam; hâlâ duplicate varsa ready işaretleme → sonraki connect tekrar dener
    if (!/already exists/i.test(msg)) {
      console.error("recurring unique index", err);
      return;
    }
  }

  constraintsReady = true;
}

const monthLocks = new Map<string, Promise<unknown>>();

async function withMonthLock<T>(month: string, fn: () => Promise<T>): Promise<T> {
  const prev = monthLocks.get(month) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const tail = prev.then(() => gate);
  monthLocks.set(month, tail);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (monthLocks.get(month) === tail) monthLocks.delete(month);
  }
}

export async function applyRecurringForMonth(month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new Error("month=yyyy-MM gerekli");
  }
  return withMonthLock(month, () => applyRecurringForMonthUnlocked(month));
}

async function applyRecurringForMonthUnlocked(month: string) {
  await ensureRecurringExpenseConstraints();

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
    recurringKey: { $gt: "" },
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
        recurringMonth: month,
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
          recurringMonth: month,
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
    try {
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
        recurringMonth: month,
      });
    } catch (err) {
      if (isDuplicateKey(err)) {
        existingKeys.add(key);
        skipped.push(`${t.category} (${t.description || "şablon"})`);
        continue;
      }
      throw err;
    }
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
        recurringMonth: month,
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
        recurringMonth: month,
        isOpening: { $ne: true },
        date: { $gte: start, $lt: end },
      },
      { $set: { date: salaryDate } }
    );
    if (existingKeys.has(key)) {
      skipped.push(`maaş · ${name}`);
      continue;
    }

    // Önce satırı kilitle (unique); avans ancak insert başarılıysa düşülür
    try {
      await Expense.create({
        kind: "isletme",
        category: name,
        description: `maaş — ${monthLabel}`,
        amountNet: amount,
        vatRate: 0,
        date: salaryDate,
        method: "bank",
        partyId: p._id,
        paidAmount: 0,
        recurringKey: key,
        recurringMonth: month,
      });
    } catch (err) {
      if (isDuplicateKey(err)) {
        existingKeys.add(key);
        skipped.push(`maaş · ${name}`);
        continue;
      }
      throw err;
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
    if (applied > 0.0001) {
      await Expense.updateOne(
        { recurringKey: key, recurringMonth: month },
        { $set: { paidAmount: applied, description: desc } }
      );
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
