import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Party } from "@/lib/models/Party";
import { Sale } from "@/lib/models/Sale";
import { Expense, Payment } from "@/lib/models/Payment";
import { BranchCiro } from "@/lib/models/BranchCiro";
import { grossFromNet, roundMoney } from "@/lib/vat";
import "@/lib/models/register";

export const dynamic = "force-dynamic";

/** Şube aylık K/Z: ciro − transfer − gider + tahsilat */
export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const sp = new URL(req.url).searchParams;
  const month = sp.get("month");
  const partyId = sp.get("partyId") || "";
  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json(
      { error: "month=yyyy-MM gerekli" },
      { status: 400 }
    );
  }

  const [y, m] = month.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));

  await connectDb();

  const ownedFilter: Record<string, unknown> = {
    type: "store",
    owned: true,
    active: { $ne: false },
  };
  if (partyId) ownedFilter._id = partyId;

  const branches = await Party.find(ownedFilter)
    .select("name code")
    .sort({ name: 1 })
    .lean();

  const label = start.toLocaleDateString("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  const results = [];
  for (const b of branches) {
    const id = String(b._id);
    const [ciros, transfers, expenses, payments] = await Promise.all([
      BranchCiro.find({
        partyId: b._id,
        date: { $gte: start, $lt: end },
      }).lean(),
      Sale.find({
        partyId: b._id,
        date: { $gte: start, $lt: end },
        isInternalTransfer: true,
      })
        .select("transferNet transferGross date note")
        .lean(),
      Expense.find({
        branchPartyId: b._id,
        date: { $gte: start, $lt: end },
        isOpening: { $ne: true },
      })
        .select("category description amountNet vatRate date")
        .lean(),
      Payment.find({
        partyId: b._id,
        direction: "receive",
        date: { $gte: start, $lt: end },
      })
        .select("amount")
        .lean(),
    ]);

    let cash = 0;
    let bank = 0;
    for (const c of ciros) {
      cash += c.cashAmount ?? 0;
      bank += c.bankAmount ?? 0;
    }
    cash = roundMoney(cash);
    bank = roundMoney(bank);
    const ciro = roundMoney(cash + bank);

    let transferNet = 0;
    let transferGross = 0;
    for (const t of transfers) {
      transferNet += t.transferNet ?? 0;
      transferGross += t.transferGross ?? 0;
    }
    transferNet = roundMoney(transferNet);
    transferGross = roundMoney(transferGross);

    let expenseNet = 0;
    let expenseGross = 0;
    const expenseRows = expenses.map((e) => {
      const net = roundMoney(e.amountNet ?? 0);
      const gross = roundMoney(grossFromNet(net, e.vatRate ?? 0));
      expenseNet += net;
      expenseGross += gross;
      return {
        _id: String(e._id),
        category: e.category,
        description: e.description,
        date: e.date,
        net,
        gross,
      };
    });
    expenseNet = roundMoney(expenseNet);
    expenseGross = roundMoney(expenseGross);

    let tahsilat = 0;
    for (const p of payments) tahsilat += p.amount ?? 0;
    tahsilat = roundMoney(tahsilat);

    const contribution = roundMoney(
      ciro - transferGross - expenseGross + tahsilat
    );

    results.push({
      partyId: id,
      name: b.name,
      ciro: { cash, bank, total: ciro, days: ciros.length },
      transfer: {
        net: transferNet,
        gross: transferGross,
        count: transfers.length,
      },
      gider: {
        net: expenseNet,
        gross: expenseGross,
        count: expenses.length,
        rows: expenseRows,
      },
      sonuc: contribution,
    });
  }

  return NextResponse.json({ month, label, branches: results });
}
