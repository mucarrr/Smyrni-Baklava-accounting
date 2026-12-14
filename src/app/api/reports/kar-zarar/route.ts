import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Sale } from "@/lib/models/Sale";
import { Expense } from "@/lib/models/Payment";
import { StockMovement } from "@/lib/models/StockMovement";
import { Material } from "@/lib/models/Material";
import { BranchCiro } from "@/lib/models/BranchCiro";
import { applyRecurringForMonth } from "@/lib/expenses-recurring";
import { grossFromNet, roundMoney } from "@/lib/vat";
import "@/lib/models/register";

export const dynamic = "force-dynamic";

/** Aylık kar / zarar: gelir − hammadde − gider */
export async function GET(req: Request) {
  const { session, error } = await requireSession();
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
  if (session?.user?.role !== "viewer") {
    try {
      await applyRecurringForMonth(month);
    } catch {
      /* şablon yoksa sorun değil */
    }
  }

  const [sales, expenses, consumes, branchCiros] = await Promise.all([
    Sale.find({
      date: { $gte: start, $lt: end },
      isOpening: { $ne: true },
    })
      .select(
        "totalRevenue totalNet totalCogs invoiced isInternalTransfer transferNet transferGross"
      )
      .lean(),
    Expense.find({
      date: { $gte: start, $lt: end },
      isOpening: { $ne: true },
    })
      .sort({ category: 1, date: 1 })
      .populate("partyId", "name type")
      .lean(),
    StockMovement.find({
      date: { $gte: start, $lt: end },
      type: "consume",
    }).lean(),
    BranchCiro.find({
      date: { $gte: start, $lt: end },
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
  let externalSalesCount = 0;
  let internalTransferCount = 0;
  let internalTransferNet = 0;
  let internalTransferGross = 0;
  for (const s of sales) {
    cogsSnapshot += s.totalCogs ?? 0;
    if (s.isInternalTransfer) {
      const tNet = s.transferNet ?? 0;
      const tGross = s.transferGross ?? 0;
      revenueNet += tNet;
      revenueGross += tGross;
      internalTransferNet += tNet;
      internalTransferGross += tGross;
      internalTransferCount += 1;
      continue;
    }
    revenueNet += s.totalNet ?? 0;
    revenueGross += s.totalRevenue ?? 0;
    externalSalesCount += 1;
    if (s.invoiced === false) salesUninvoiced += 1;
    else salesInvoiced += 1;
  }
  let branchCiroTotal = 0;
  for (const c of branchCiros) {
    branchCiroTotal += (c.cashAmount ?? 0) + (c.bankAmount ?? 0);
  }
  // Kendi şube dükkân cirosu merkeze dahil değil — ayrı raporlanır
  // İç transfer (şubeye giden ürün özel fiyatı) merkez gelire dahil
  branchCiroTotal = roundMoney(branchCiroTotal);
  revenueNet = roundMoney(revenueNet);
  revenueGross = roundMoney(revenueGross);
  cogsSnapshot = roundMoney(cogsSnapshot);
  internalTransferNet = roundMoney(internalTransferNet);
  internalTransferGross = roundMoney(internalTransferGross);

  const byCategory = new Map<
    string,
    { category: string; net: number; gross: number; count: number }
  >();
  let expenseNet = 0;
  let expenseGross = 0;
  let isletmeNet = 0;
  let isletmeGross = 0;
  let isletmeCount = 0;
  let demirbasNet = 0;
  let demirbasGross = 0;
  let demirbasCount = 0;
  let extraNet = 0;
  let extraGross = 0;
  let extraCount = 0;

  function expenseBucket(cat: string): "demirbas" | "extra" | "isletme" {
    const key = cat.trim().toLocaleLowerCase("tr-TR");
    if (key === "demirbaş" || key === "demirbas") return "demirbas";
    if (key === "extra") return "extra";
    return "isletme";
  }

  for (const e of expenses) {
    const net = e.amountNet ?? 0;
    const vatRate =
      e.vatRate === 0 || e.vatRate === 0.13 || e.vatRate === 0.24
        ? e.vatRate
        : 0;
    const g = grossFromNet(net, vatRate);
    expenseNet += net;
    expenseGross += g;
    const party =
      e.partyId && typeof e.partyId === "object" && "name" in e.partyId
        ? (e.partyId as { name?: string; type?: string })
        : null;
    const rawCat = (e.category || "diğer").trim() || "diğer";
    const salaryLine =
      String(e.recurringKey || "").startsWith("salary:") ||
      (party?.type === "staff" && rawCat.toLocaleLowerCase("tr-TR") === "maaş");
    const cat = salaryLine
      ? (party?.name || "").trim() || rawCat
      : rawCat;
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

    const bucket = expenseBucket(cat);
    if (bucket === "demirbas") {
      demirbasNet += net;
      demirbasGross += g;
      demirbasCount += 1;
    } else if (bucket === "extra") {
      extraNet += net;
      extraGross += g;
      extraCount += 1;
    } else {
      isletmeNet += net;
      isletmeGross += g;
      isletmeCount += 1;
    }
  }
  expenseNet = roundMoney(expenseNet);
  expenseGross = roundMoney(expenseGross);
  isletmeNet = roundMoney(isletmeNet);
  isletmeGross = roundMoney(isletmeGross);
  demirbasNet = roundMoney(demirbasNet);
  demirbasGross = roundMoney(demirbasGross);
  extraNet = roundMoney(extraNet);
  extraGross = roundMoney(extraGross);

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
      salesCount: externalSalesCount,
      invoicedCount: salesInvoiced,
      uninvoicedCount: salesUninvoiced,
      internalTransfer: internalTransferGross,
      internalTransferNet,
      internalTransferCount,
      branchCiro: branchCiroTotal,
      branchCiroCount: branchCiros.length,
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
      isletme: {
        net: isletmeNet,
        gross: isletmeGross,
        count: isletmeCount,
      },
      demirbas: {
        net: demirbasNet,
        gross: demirbasGross,
        count: demirbasCount,
      },
      extra: {
        net: extraNet,
        gross: extraGross,
        count: extraCount,
      },
    },
    kar: {
      brutNet: grossProfitNet,
      brutGross: grossProfitGross,
      netNet: netProfitNet,
      netGross: netProfitGross,
    },
  });
}
