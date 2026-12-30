import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Party } from "@/lib/models/Party";
import { Sale } from "@/lib/models/Sale";
import { Purchase } from "@/lib/models/Purchase";
import { Expense, Payment } from "@/lib/models/Payment";
import { BranchCiro } from "@/lib/models/BranchCiro";
import { grossFromNet, roundMoney } from "@/lib/vat";
import "@/lib/models/register";

export const dynamic = "force-dynamic";

const METHOD_LABEL: Record<string, string> = {
  cash: "Nakit",
  bank: "Banka",
};

function monthRange(month: string) {
  const [y, m] = month.split("-").map(Number);
  return {
    start: new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0)),
    end: new Date(Date.UTC(y, m, 1, 0, 0, 0, 0)),
  };
}

function linesLabel(
  sale: {
    isOpening?: boolean;
    lines?: { productId?: unknown; qty?: number }[];
  }
) {
  if (sale.isOpening) return "Açılış alacağı";
  return (
    (sale.lines ?? [])
      .map((l) => {
        const name =
          l.productId &&
          typeof l.productId === "object" &&
          "name" in l.productId
            ? String((l.productId as { name?: string }).name ?? "?")
            : "?";
        return `${name} × ${l.qty ?? 0}`;
      })
      .join(" · ") || "—"
  );
}

/** Kendi şube aylık özet: ciro, sevkiyat, tahsilat, gider, K/Z */
export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const sp = new URL(req.url).searchParams;
  const month = sp.get("month") || "";
  const partyId = sp.get("partyId") || "";
  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json(
      { error: "month=yyyy-MM gerekli" },
      { status: 400 }
    );
  }
  if (!partyId) {
    return NextResponse.json({ error: "partyId gerekli" }, { status: 400 });
  }

  await connectDb();
  const party = await Party.findById(partyId).lean();
  if (
    !party ||
    party.active === false ||
    party.type !== "store" ||
    !party.owned
  ) {
    return NextResponse.json(
      { error: "Kendi şube bulunamadı" },
      { status: 404 }
    );
  }

  const { start, end } = monthRange(month);
  const dateInMonth = { $gte: start, $lt: end };
  const glyfadaHint = /gl[iy]fada/i.test(party.name);

  const [
    ciros,
    sales,
    payments,
    linkedExpenses,
    unlinkedExpenses,
    allSales,
  ] = await Promise.all([
      BranchCiro.find({ partyId: party._id, date: dateInMonth })
        .sort({ date: -1, createdAt: -1 })
        .lean(),
      Sale.find({
        partyId: party._id,
        date: dateInMonth,
        isOpening: { $ne: true },
      })
        .sort({ date: -1, createdAt: -1 })
        .populate("lines.productId", "name")
        .lean(),
      Payment.find({
        partyId: party._id,
        direction: "receive",
        date: dateInMonth,
      })
        .sort({ date: -1, createdAt: -1 })
        .lean(),
      Expense.find({
        branchPartyId: party._id,
        date: dateInMonth,
        isOpening: { $ne: true },
      })
        .sort({ date: -1, createdAt: -1 })
        .lean(),
      glyfadaHint
        ? Expense.find({
            $or: [
              { branchPartyId: { $exists: false } },
              { branchPartyId: null },
            ],
            category: /glyfada\s*sube/i,
            date: dateInMonth,
            isOpening: { $ne: true },
          })
            .sort({ date: -1, createdAt: -1 })
            .lean()
        : Promise.resolve([]),
      Sale.find({ partyId: party._id })
        .select("totalRevenue paidAmount isOpening")
        .lean(),
    ]);

  const satinParty = glyfadaHint
    ? await Party.findOne({
        name: "GLYFADA SUBE SATIN ALMA",
        active: { $ne: false },
      }).lean()
    : null;
  const satinPurchases = satinParty
    ? await Purchase.find({ partyId: satinParty._id })
        .sort({ date: 1, createdAt: 1 })
        .lean()
    : [];

  let cash = 0;
  let bank = 0;
  const ciroRows = ciros.map((c) => {
    cash += c.cashAmount ?? 0;
    bank += c.bankAmount ?? 0;
    return {
      _id: String(c._id),
      date: c.date,
      cashAmount: roundMoney(c.cashAmount ?? 0),
      bankAmount: roundMoney(c.bankAmount ?? 0),
      note: c.note || "",
    };
  });
  cash = roundMoney(cash);
  bank = roundMoney(bank);
  const ciroTotal = roundMoney(cash + bank);

  let transferNet = 0;
  let transferGross = 0;
  let transferCount = 0;
  const transferRows = sales.map((s) => {
    const total = roundMoney(s.totalRevenue ?? 0);
    const paid = roundMoney(s.paidAmount ?? 0);
    if (s.isInternalTransfer) {
      transferNet += s.transferNet ?? s.totalNet ?? 0;
      transferGross += s.transferGross ?? total;
      transferCount += 1;
    }
    return {
      id: String(s._id),
      date: s.date,
      linesLabel: linesLabel(s),
      note: s.note || "",
      isInternalTransfer: Boolean(s.isInternalTransfer),
      total,
      paid,
      remaining: roundMoney(total - paid),
    };
  });
  transferNet = roundMoney(transferNet);
  transferGross = roundMoney(transferGross);

  let paymentTotal = 0;
  const paymentRows = payments.map((p) => {
    paymentTotal += p.amount ?? 0;
    return {
      id: String(p._id),
      date: p.date,
      amount: roundMoney(p.amount ?? 0),
      method: p.method || "cash",
      methodLabel: METHOD_LABEL[p.method || "cash"] || p.method,
      note: p.note || "",
    };
  });
  paymentTotal = roundMoney(paymentTotal);

  function mapExpense(
    e: (typeof linkedExpenses)[number],
    linked: boolean
  ) {
    const net = roundMoney(e.amountNet ?? 0);
    const gross = roundMoney(grossFromNet(net, e.vatRate ?? 0));
    const paid = roundMoney(e.paidAmount ?? 0);
    return {
      id: String(e._id),
      date: e.date,
      category: e.category,
      description: e.description || "",
      net,
      gross,
      paid,
      remaining: roundMoney(gross - paid),
      linked,
    };
  }

  const giderRows = linkedExpenses.map((e) => mapExpense(e, true));
  const unlinkedRows = unlinkedExpenses.map((e) => mapExpense(e, false));
  let expenseNet = 0;
  let expenseGross = 0;
  let expensePaid = 0;
  for (const r of giderRows) {
    expenseNet += r.net;
    expenseGross += r.gross;
    expensePaid += r.paid;
  }
  expenseNet = roundMoney(expenseNet);
  expenseGross = roundMoney(expenseGross);
  expensePaid = roundMoney(expensePaid);

  const remaining = roundMoney(
    allSales.reduce((s, x) => {
      if (x.isOpening) return s;
      return s + ((x.totalRevenue ?? 0) - (x.paidAmount ?? 0));
    }, 0) - (party.saleCredit ?? 0)
  );

  let devirTotal = 0;
  let devirPaid = 0;
  const devirRows = satinPurchases.map((p) => {
    const total = roundMoney(p.totalGross ?? 0);
    const paid = roundMoney(p.paidAmount ?? 0);
    devirTotal += total;
    devirPaid += paid;
    return {
      id: String(p._id),
      date: p.date,
      note: p.isOpening
        ? "GLYFADA SUBE SATIN ALMA · Açılış borcu"
        : p.invoiceNo || p.note || "GLYFADA SUBE SATIN ALMA",
      total,
      paid,
      remaining: roundMoney(total - paid),
    };
  });
  const satinCredit = roundMoney(satinParty?.purchaseCredit ?? 0);
  devirTotal = roundMoney(devirTotal);
  devirPaid = roundMoney(devirPaid);

  const label = start.toLocaleDateString("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  return NextResponse.json({
    month,
    label,
    partyId: String(party._id),
    name: party.name,
    remaining,
    saleCredit: roundMoney(party.saleCredit ?? 0),
    devir: {
      total: devirTotal,
      paid: devirPaid,
      remaining: roundMoney(devirTotal - devirPaid - satinCredit),
      rows: devirRows,
    },
    ciro: {
      cash,
      bank,
      total: ciroTotal,
      days: ciroRows.length,
      rows: ciroRows,
    },
    transfer: {
      net: transferNet,
      gross: transferGross,
      count: transferCount,
      rows: transferRows,
    },
    payments: {
      total: paymentTotal,
      count: paymentRows.length,
      rows: paymentRows,
    },
    gider: {
      net: expenseNet,
      gross: expenseGross,
      paid: expensePaid,
      remaining: roundMoney(expenseGross - expensePaid),
      count: giderRows.length,
      rows: giderRows,
      unlinkedRows,
    },
    sonuc: roundMoney(
      ciroTotal - transferGross - expenseGross + paymentTotal
    ),
  });
}
