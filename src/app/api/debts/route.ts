import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Purchase } from "@/lib/models/Purchase";
import { Expense, Payment } from "@/lib/models/Payment";
import { Party } from "@/lib/models/Party";
import { grossFromNet, roundMoney } from "@/lib/vat";

type PartyPop = {
  _id?: unknown;
  name?: string;
  type?: string;
};

function formatPlain(n: number) {
  return `${n.toFixed(2)} EUR`;
}

/** Tüm açık borçlar: tedarikçi + şahıs + sabit gider */
export async function GET() {
  const { error } = await requireSession();
  if (error) return error;

  await connectDb();

  const [purchases, expenses, staff] = await Promise.all([
    Purchase.find()
      .sort({ date: -1 })
      .limit(300)
      .populate("partyId", "name type")
      .lean(),
    Expense.find()
      .sort({ date: -1 })
      .limit(300)
      .populate("partyId", "name type")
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

  const purchaseRows = purchases
    .map((p) => {
      const total = roundMoney(p.totalGross ?? 0);
      const paid = roundMoney(p.paidAmount ?? 0);
      const remaining = roundMoney(total - paid);
      const party =
        p.partyId && typeof p.partyId === "object" && "name" in p.partyId
          ? (p.partyId as PartyPop)
          : null;
      const partyType = party?.type === "person" ? "person" : "supplier";
      const id = String(p._id);
      return {
        id,
        source: "purchase" as const,
        date: p.date,
        partyName: party?.name ?? "—",
        partyId: party?._id ? String(party._id) : "",
        partyType,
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

  const supplierInvoices = purchaseRows.filter((r) => r.partyType === "supplier");
  const personInvoices = purchaseRows.filter((r) => r.partyType === "person");

  function balancesFor(
    rows: typeof purchaseRows
  ): { partyName: string; total: number; paid: number; remaining: number }[] {
    const byParty = new Map<
      string,
      { partyName: string; total: number; paid: number; remaining: number }
    >();
    for (const row of rows) {
      const key = row.partyId || row.partyName;
      const cur = byParty.get(key) ?? {
        partyName: row.partyName,
        total: 0,
        paid: 0,
        remaining: 0,
      };
      cur.total = roundMoney(cur.total + row.total);
      cur.paid = roundMoney(cur.paid + row.paid);
      cur.remaining = roundMoney(cur.remaining + row.remaining);
      byParty.set(key, cur);
    }
    return Array.from(byParty.values()).sort((a, b) =>
      a.partyName.localeCompare(b.partyName, "tr")
    );
  }

  const expenseRows = expenses
    .map((e) => {
      const net = e.amountNet ?? 0;
      const rate = e.vatRate ?? 0;
      const total = grossFromNet(net, rate);
      const paid = roundMoney(e.paidAmount ?? 0);
      const remaining = roundMoney(total - paid);
      const party =
        e.partyId && typeof e.partyId === "object" && "name" in e.partyId
          ? (e.partyId as { _id?: unknown; name?: string; type?: string })
          : null;
      const isStaff = party?.type === "staff";
      return {
        id: String(e._id),
        source: "expense" as const,
        date: e.date,
        category:
          isStaff && !e.isOpening && party?.name
            ? party.name
            : e.category,
        description: e.isOpening
          ? e.description ||
            (isStaff ? "Açılış personel borcu" : "Açılış gider borcu")
          : e.description || "",
        partyId: party?._id ? String(party._id) : "",
        partyName: party?.name || "",
        partyType: party?.type || "",
        method: e.method,
        isOpening: Boolean(e.isOpening),
        total,
        paid,
        remaining,
      };
    })
    .filter((x) => x.remaining > 0.0001);

  const todayNoon = (() => {
    const day = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    return new Date(`${day}T12:00:00.000Z`);
  })();
  const notDueYet = (r: (typeof expenseRows)[number]) =>
    !r.isOpening && new Date(r.date).getTime() > todayNoon.getTime();

  const staffDebts = expenseRows.filter(
    (r) => r.partyType === "staff" && r.isOpening
  );
  const expenseDebts = expenseRows.filter(
    (r) => !(r.partyType === "staff" && r.isOpening) && !notDueYet(r)
  );

  const expenseOpenTotal = roundMoney(
    expenseDebts.reduce((s, e) => s + e.remaining, 0)
  );
  const staffOpenTotal = roundMoney(
    staffDebts.reduce((s, e) => s + e.remaining, 0)
  );

  const staffByParty = new Map<
    string,
    { partyName: string; total: number; paid: number; remaining: number }
  >();
  for (const row of staffDebts) {
    const key = row.partyId || row.partyName;
    const cur = staffByParty.get(key) ?? {
      partyName: row.partyName || "—",
      total: 0,
      paid: 0,
      remaining: 0,
    };
    cur.total = roundMoney(cur.total + row.total);
    cur.paid = roundMoney(cur.paid + row.paid);
    cur.remaining = roundMoney(cur.remaining + row.remaining);
    staffByParty.set(key, cur);
  }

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
  const personOpenTotal = roundMoney(
    personInvoices.reduce((s, r) => s + r.remaining, 0)
  );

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
    ...personInvoices.map((r) => ({
      id: r.id,
      source: "purchase" as const,
      date: r.date,
      kindLabel: r.isOpening ? "Açılış (şahıs)" : "Şahıs",
      name: r.partyName,
      detail: r.detail,
      amount: r.remaining,
      note: r.isOpening
        ? `Açılış · borç ${formatPlain(r.total)} · ödenen ${formatPlain(r.paid)}`
        : `Borç ${formatPlain(r.total)} · ödenen ${formatPlain(r.paid)}`,
    })),
    ...staffDebts.map((r) => ({
      id: r.id,
      source: "expense" as const,
      date: r.date,
      kindLabel: r.isOpening ? "Açılış (personel)" : "Personel",
      name: r.partyName || r.category,
      detail: r.description || "—",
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
  ].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  return NextResponse.json({
    totals: {
      supplierOpen: supplierOpenTotal,
      personOpen: personOpenTotal,
      staffOpen: staffOpenTotal,
      expenseOpen: expenseOpenTotal,
      salaryMonthly: salaryTotal,
      combined: roundMoney(
        supplierOpenTotal +
          personOpenTotal +
          staffOpenTotal +
          expenseOpenTotal
      ),
    },
    supplierInvoices,
    personInvoices,
    supplierBalances: balancesFor(supplierInvoices),
    personBalances: balancesFor(personInvoices),
    staffDebts,
    staffBalances: Array.from(staffByParty.values()).sort((a, b) =>
      a.partyName.localeCompare(b.partyName, "tr")
    ),
    expenseDebts,
    /** geriye uyum */
    expensesThisMonth: expenseDebts,
    salaries: salaryRows,
    allItems,
  });
}
