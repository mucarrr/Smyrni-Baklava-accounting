import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Sale } from "@/lib/models/Sale";
import { Expense } from "@/lib/models/Payment";
import { StockMovement } from "@/lib/models/StockMovement";
import { Material } from "@/lib/models/Material";
import { applyRecurringForMonth } from "@/lib/expenses-recurring";
import { grossFromNet, roundMoney } from "@/lib/vat";

export const dynamic = "force-dynamic";

/** Aylık kar / zarar: gelir − hammadde − gider */
export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const month = new URL(req.url).searchParams.get("month");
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
  // Sabit gider / maaş satırlarını aya uygula (idempotent)
  try {
    await applyRecurringForMonth(month);
  } catch {
    /* şablon yoksa sorun değil */
  }

  const [sales, expenses, consumes] = await Promise.all([
    Sale.find({
      date: { $gte: start, $lt: end },
      isOpening: { $ne: true },
    })
      .select("totalRevenue totalNet totalCogs invoiced")
      .lean(),
    Expense.find({
      date: { $gte: start, $lt: end },
      isOpening: { $ne: true },
    })
      .sort({ category: 1, date: 1 })
      .lean(),
    StockMovement.find({
      date: { $gte: start, $lt: end },
      type: "consume",
    }).lean(),
  ]);

  const label = start.toLocaleDateString("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  let revenueNet = 0;
  let revenueGross = 0;
  let cogsSnapshot = 0;
  let salesInvoiced = 0;
  let salesUninvoiced = 0;
  for (const s of sales) {
    revenueNet += s.totalNet ?? 0;
    revenueGross += s.totalRevenue ?? 0;
    cogsSnapshot += s.totalCogs ?? 0;
    if (s.invoiced === false) salesUninvoiced += 1;
    else salesInvoiced += 1;
  }
  revenueNet = roundMoney(revenueNet);
  revenueGross = roundMoney(revenueGross);
  cogsSnapshot = roundMoney(cogsSnapshot);

  const byCategory = new Map<
    string,
    { category: string; net: number; gross: number; count: number }
  >();
  let expenseNet = 0;
  let expenseGross = 0;
  for (const e of expenses) {
    const net = e.amountNet ?? 0;
    const vatRate =
      e.vatRate === 0 || e.vatRate === 0.13 || e.vatRate === 0.24
        ? e.vatRate
        : 0;
    const g = grossFromNet(net, vatRate);
    expenseNet += net;
    expenseGross += g;
    const cat = (e.category || "diğer").trim() || "diğer";
    const cur = byCategory.get(cat) ?? {
      category: cat,
      net: 0,
      gross: 0,
      count: 0,
    };
    cur.net = roundMoney(cur.net + net);
    cur.gross = roundMoney(cur.gross + g);
    cur.count += 1;
    byCategory.set(cat, cur);
  }
  expenseNet = roundMoney(expenseNet);
  expenseGross = roundMoney(expenseGross);

  const matIds = [...new Set(consumes.map((x) => String(x.materialId)))];
  const materials = await Material.find({ _id: { $in: matIds } }).lean();
  const matById = new Map(materials.map((m) => [String(m._id), m]));

  type MatRow = {
    materialId: string;
    name: string;
    code: string;
    unit: string;
    qty: number;
    net: number;
    gross: number;
  };
  const byMaterial = new Map<string, MatRow>();
  let materialNet = 0;
  let materialGross = 0;
  let materialQty = 0;

  for (const mov of consumes) {
    const id = String(mov.materialId);
    const mat = matById.get(id);
    const qty = Math.abs(mov.qty ?? 0);
    const unitPrice = mov.unitPrice ?? mat?.lastPurchasePrice ?? 0;
    const vatRate =
      mov.vatRate === 0 || mov.vatRate === 0.13 || mov.vatRate === 0.24
        ? mov.vatRate
        : mat?.vatRate === 0 || mat?.vatRate === 0.24
          ? mat.vatRate
          : 0.13;
    const net = roundMoney(qty * unitPrice);
    const gross = grossFromNet(net, vatRate);
    materialNet += net;
    materialGross += gross;
    materialQty += qty;

    const cur = byMaterial.get(id) ?? {
      materialId: id,
      name: mat?.name?.trim() || "—",
      code: (mov.code || mat?.code || "").trim() || "—",
      unit: mat?.unit || "",
      qty: 0,
      net: 0,
      gross: 0,
    };
    cur.qty = roundMoney(cur.qty + qty);
    cur.net = roundMoney(cur.net + net);
    cur.gross = roundMoney(cur.gross + gross);
    byMaterial.set(id, cur);
  }
  materialNet = roundMoney(materialNet);
  materialGross = roundMoney(materialGross);
  materialQty = roundMoney(materialQty);

  const grossProfitNet = roundMoney(revenueNet - materialNet);
  const grossProfitGross = roundMoney(revenueGross - materialGross);
  const netProfitNet = roundMoney(grossProfitNet - expenseNet);
  const netProfitGross = roundMoney(grossProfitGross - expenseGross);

  const expenseRows = Array.from(byCategory.values()).sort((a, b) =>
    a.category.localeCompare(b.category, "tr")
  );
  const materialRows = Array.from(byMaterial.values()).sort((a, b) =>
    a.name.localeCompare(b.name, "tr")
  );

  return NextResponse.json({
    month,
    label,
    gelir: {
      net: revenueNet,
      gross: revenueGross,
      salesCount: sales.length,
      invoicedCount: salesInvoiced,
      uninvoicedCount: salesUninvoiced,
      cogsSnapshot,
    },
    hammadde: {
      net: materialNet,
      gross: materialGross,
      qty: materialQty,
      rows: materialRows,
      movementCount: consumes.length,
    },
    gider: {
      net: expenseNet,
      gross: expenseGross,
      count: expenses.length,
      byCategory: expenseRows,
    },
    kar: {
      brutNet: grossProfitNet,
      brutGross: grossProfitGross,
      netNet: netProfitNet,
      netGross: netProfitGross,
    },
  });
}
