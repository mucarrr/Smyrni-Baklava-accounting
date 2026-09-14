import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Purchase } from "@/lib/models/Purchase";
import { Expense, Payment } from "@/lib/models/Payment";
import { Party } from "@/lib/models/Party";
import { grossFromNet, roundMoney } from "@/lib/vat";

/** Tüm açık borçlar: tedarikçi + sabit gider */
export async function GET() {
  const { error } = await requireSession();
  if (error) return error;

  await connectDb();

  const [purchases, expenses, staff] = await Promise.all([
    Purchase.find()
      .sort({ date: -1 })
      .limit(300)
      .populate("partyId", "name")
      .lean(),
    Expense.find()
      .sort({ date: -1 })
      .limit(300)
      .populate("partyId", "name")
      .lean(),
    Party.find({ type: "staff", active: true }).sort({ name: 1 }).lean(),
  ]);

  const paidPurchaseIds = purchases
    .filter((p) => roundMoney(p.paidAmount ?? 0) > 0.0001)
    .map((p) => p._id);
  const purchasePayments = paidPurchaseIds.length
    ? await Payment.find({
        purchaseId: { $in: paidPurchaseIds },
        direction: "pay",
      })
        .sort({ date: -1, createdAt: -1 })
        .lean()
    : [];
  const purchasePayMethodById = new Map<string, string>();
  for (const pay of purchasePayments) {
    const key = String(pay.purchaseId);
    if (!purchasePayMethodById.has(key)) {
      purchasePayMethodById.set(key, pay.method === "bank" ? "bank" : "cash");
    }
  }

  const supplierInvoices = purchases
    .map((p) => {
      const total = roundMoney(p.totalGross ?? 0);
      const paid = roundMoney(p.paidAmount ?? 0);
      const remaining = roundMoney(total - paid);
      const party =
        p.partyId && typeof p.partyId === "object" && "name" in p.partyId
          ? (p.partyId as { _id?: unknown; name?: string })
          : null;
      const id = String(p._id);
      return {
        id,
        source: "purchase" as const,
        date: p.date,
        partyName: party?.name ?? "—",
        partyId: party?._id ? String(party._id) : "",
        detail: p.isOpening
          ? "Açılış borcu"
          : (p.invoiceNo || "").trim() || "Faturasız",
        isOpening: Boolean(p.isOpening),
        note: (p.note || "").trim(),
        payMethod: purchasePayMethodById.get(id) ?? "cash",
        total,
        paid,
        remaining,
      };
    })
    .filter((x) => x.remaining > 0.0001);

  const supplierByParty = new Map<
    string,
    { partyName: string; total: number; paid: number; remaining: number }
  >();
  for (const row of supplierInvoices) {
    const key = row.partyId || row.partyName;
    const cur = supplierByParty.get(key) ?? {
      partyName: row.partyName,
      total: 0,
      paid: 0,
      remaining: 0,
    };
    cur.total = roundMoney(cur.total + row.total);
    cur.paid = roundMoney(cur.paid + row.paid);
    cur.remaining = roundMoney(cur.remaining + row.remaining);
    supplierByParty.set(key, cur);
  }

  const expenseDebts = expenses
    .map((e) => {
      const net = e.amountNet ?? 0;
      const rate = e.vatRate ?? 0;
      const total = grossFromNet(net, rate);
      const paid = roundMoney(e.paidAmount ?? 0);
      const remaining = roundMoney(total - paid);
      const party =
        e.partyId && typeof e.partyId === "object" && "name" in e.partyId
          ? (e.partyId as { name?: string }).name
          : "";
      return {
        id: String(e._id),
        source: "expense" as const,
        date: e.date,
        category: e.category,
        description: e.isOpening
          ? e.description || "Açılış gider borcu"
          : e.description || "",
        partyName: party || "",
        method: e.method,
        isOpening: Boolean(e.isOpening),
        total,
        paid,
        remaining,
      };
    })
    .filter((x) => x.remaining > 0.0001);

  const expenseOpenTotal = roundMoney(
    expenseDebts.reduce((s, e) => s + e.remaining, 0)
  );

  const salaryRows = staff.map((p) => ({
    id: String(p._id),
    source: "salary" as const,
    partyName: p.name,
    amount: roundMoney(p.salaryAmount ?? 0),
  }));
  const salaryTotal = roundMoney(
    salaryRows.reduce((s, r) => s + r.amount, 0)
  );

  const supplierOpenTotal = roundMoney(
    supplierInvoices.reduce((s, r) => s + r.remaining, 0)
  );

  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();

  const allItems = [
    ...supplierInvoices.map((r) => ({
      id: r.id,
      source: "purchase" as const,
      date: r.date,
      kindLabel: r.isOpening ? "Açılış (tedarikçi)" : "Tedarikçi",
      name: r.partyName,
      detail: r.detail,
      amount: r.remaining,
      note: r.isOpening
        ? `Açılış · borç ${formatPlain(r.total)} · ödenen ${formatPlain(r.paid)}`
        : `Borç ${formatPlain(r.total)} · ödenen ${formatPlain(r.paid)}`,
    })),
    ...expenseDebts.map((r) => ({
      id: r.id,
      source: "expense" as const,
      date: r.date,
      kindLabel: r.isOpening ? "Açılış (gider)" : "Sabit gider",
      name: r.category,
      detail: [r.description, r.partyName].filter(Boolean).join(" · ") || "—",
      amount: r.remaining,
      note: r.isOpening
        ? `Açılış · borç ${formatPlain(r.total)} · ödenen ${formatPlain(r.paid)}`
        : `Borç ${formatPlain(r.total)} · ödenen ${formatPlain(r.paid)}`,
    })),
    ...salaryRows
      .filter((r) => r.amount > 0)
      .map((r) => ({
        id: r.id,
        source: "salary" as const,
        date: new Date(Date.UTC(y, m, 1)).toISOString(),
        kindLabel: "Maaş (cari)",
        name: r.partyName,
        detail: "Aylık tanımlı maaş — gider kaydı ayrı oluşur",
        amount: r.amount,
        note: "Referans",
      })),
  ].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  return NextResponse.json({
    totals: {
      supplierOpen: supplierOpenTotal,
      expenseOpen: expenseOpenTotal,
      salaryMonthly: salaryTotal,
      combined: roundMoney(supplierOpenTotal + expenseOpenTotal),
    },
    supplierInvoices,
    supplierBalances: Array.from(supplierByParty.values()).sort((a, b) =>
      a.partyName.localeCompare(b.partyName, "tr")
    ),
    expenseDebts,
    /** geriye uyum */
    expensesThisMonth: expenseDebts,
    salaries: salaryRows,
    allItems,
  });
}

function formatPlain(n: number) {
  return `${n.toFixed(2)} EUR`;
}
