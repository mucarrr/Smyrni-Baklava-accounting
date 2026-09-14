import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { StockMovement } from "@/lib/models/StockMovement";
import { Material } from "@/lib/models/Material";
import { grossFromNet, roundMoney, vatAmount } from "@/lib/vat";

/** ?month=yyyy-MM → o ayın giriş / kullanım listesi */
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
  const movements = await StockMovement.find({
    date: { $gte: start, $lt: end },
    type: { $in: ["opening", "purchase", "consume"] },
  })
    .sort({ date: 1, createdAt: 1 })
    .lean();

  const matIds = [...new Set(movements.map((x) => String(x.materialId)))];
  const materials = await Material.find({ _id: { $in: matIds } }).lean();
  const matById = new Map(materials.map((m) => [String(m._id), m]));

  const label = start.toLocaleDateString("tr-TR", {
    month: "long",
    year: "numeric",
  });

  type Row = {
    _id: string;
    date: string;
    type: string;
    name: string;
    code: string;
    unit: string;
    qty: number;
    unitPrice: number;
    vatLine: number;
    valueGross: number;
    note: string;
  };

  const incoming: Row[] = [];
  const used: Row[] = [];

  for (const mov of movements) {
    const mat = matById.get(String(mov.materialId));
    const name = mat?.name?.trim() || "—";
    const code = (mov.code || mat?.code || "").trim() || "—";
    const unit = mat?.unit || "";
    const vat = mov.vatRate ?? mat?.vatRate ?? 0;
    const net = mov.unitPrice ?? 0;
    const qtyAbs = Math.abs(mov.qty);
    const row: Row = {
      _id: String(mov._id),
      date: mov.date.toISOString(),
      type: mov.type,
      name,
      code,
      unit,
      qty: qtyAbs,
      unitPrice: net,
      vatLine: roundMoney(qtyAbs * vatAmount(net, vat)),
      valueGross: roundMoney(qtyAbs * grossFromNet(net, vat)),
      note: mov.note || "",
    };

    if (mov.type === "opening" || mov.type === "purchase") {
      incoming.push(row);
    } else if (mov.type === "consume") {
      used.push(row);
    }
  }

  const sumGross = (rows: Row[]) =>
    roundMoney(rows.reduce((s, r) => s + r.valueGross, 0));

  return NextResponse.json({
    month,
    label,
    incoming,
    used,
    totals: {
      incomingQty: roundMoney(incoming.reduce((s, r) => s + r.qty, 0)),
      incomingValue: sumGross(incoming),
      usedQty: roundMoney(used.reduce((s, r) => s + r.qty, 0)),
      usedValue: sumGross(used),
    },
  });
}
