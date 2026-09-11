import { Types } from "mongoose";
import { Material } from "@/lib/models/Material";
import { StockMovement } from "@/lib/models/StockMovement";
import { grossFromNet, roundMoney, vatAmount } from "@/lib/vat";

export function materialNameKey(name: string) {
  return name.trim().toLocaleLowerCase("tr-TR");
}

export function materialCodeKey(code: string | undefined | null) {
  const c = (code ?? "").trim();
  if (!c || c === "—") return "_";
  return c.toLocaleLowerCase("tr-TR");
}

export async function findMaterialsByNameKey(nameKey: string) {
  const materials = await Material.find({ active: true }).lean();
  return materials.filter(
    (m) => materialNameKey(m.name) === materialNameKey(nameKey)
  );
}

type LeanMov = {
  _id: Types.ObjectId;
  materialId: Types.ObjectId | string;
  type: string;
  qty: number;
  unitPrice?: number;
  vatRate?: number;
  date: Date;
  code?: string;
  expiryDate?: Date;
  sourceMovementId?: Types.ObjectId | string;
};

function monthKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function firstOfMonth(year: number, monthIndex: number) {
  return new Date(year, monthIndex, 1, 0, 0, 0, 0);
}

function addMonths(d: Date, n: number) {
  return new Date(d.getFullYear(), d.getMonth() + n, 1);
}

type MonthStat = {
  month: string;
  label: string;
  openingStock: number;
  used: number;
  usedValue: number;
};

function buildMonths(movements: LeanMov[]): MonthStat[] {
  if (!movements.length) return [];

  const first = new Date(movements[0].date);
  const now = new Date();
  let cursor = firstOfMonth(first.getFullYear(), first.getMonth());
  const end = firstOfMonth(now.getFullYear(), now.getMonth());
  const months: MonthStat[] = [];

  while (cursor <= end) {
    const next = addMonths(cursor, 1);
    let openingStock = 0;
    let used = 0;
    let usedValue = 0;

    for (const mov of movements) {
      const t = new Date(mov.date).getTime();
      if (t < cursor.getTime()) {
        openingStock += mov.qty;
      } else if (t < next.getTime()) {
        if (mov.type === "consume") {
          const q = Math.abs(mov.qty);
          used += q;
          usedValue += q * (mov.unitPrice ?? 0);
        }
      }
    }

    months.push({
      month: monthKey(cursor),
      label: cursor.toLocaleDateString("tr-TR", {
        month: "long",
        year: "numeric",
      }),
      openingStock: roundMoney(openingStock),
      used: roundMoney(used),
      usedValue: roundMoney(usedValue),
    });

    cursor = next;
  }

  months.reverse();
  return months;
}

/** Ürün adı bazlı ayrıntı: aylık özet + tüm giriş satırları (bitenler dahil) */
export async function productDetailByNameKey(nameKey: string) {
  const materials = await findMaterialsByNameKey(nameKey);
  if (!materials.length) return null;

  const materialById = new Map(
    materials.map((m) => [String(m._id), m] as const)
  );
  const ids = materials.map((m) => m._id);

  const movements = (await StockMovement.find({
    materialId: { $in: ids },
  })
    .sort({ date: 1, createdAt: 1 })
    .lean()) as LeanMov[];

  const displayName = materials[0].name.trim();
  const unit = materials[0].unit;
  const qtyOnHand = roundMoney(
    materials.reduce((s, m) => s + (m.qtyOnHand ?? 0), 0)
  );

  const months = buildMonths(movements);
  const monthMap = new Map(months.map((m) => [m.month, m]));

  const usedByOpening = new Map<string, number>();
  for (const mov of movements) {
    if (mov.type !== "consume" || !mov.sourceMovementId) continue;
    const src = String(mov.sourceMovementId);
    usedByOpening.set(src, (usedByOpening.get(src) ?? 0) + Math.abs(mov.qty));
  }

  const openings = movements
    .filter((m) => m.type === "opening")
    .map((mov) => {
      const mat = materialById.get(String(mov.materialId));
      const usedQty = usedByOpening.get(String(mov._id)) ?? 0;
      const remainingQty = Math.max(0, roundMoney(mov.qty - usedQty));
      const code = (mov.code || mat?.code || "").trim() || "—";
      const vat = mov.vatRate ?? mat?.vatRate ?? 0;
      const net = mov.unitPrice ?? 0;
      const vatLine = roundMoney(remainingQty * vatAmount(net, vat));
      const valueGross = roundMoney(remainingQty * grossFromNet(net, vat));
      const mk = monthKey(new Date(mov.date));
      const monthStat = monthMap.get(mk);
      return {
        _id: String(mov._id),
        date: mov.date,
        code,
        expiryDate: mov.expiryDate ?? null,
        unit,
        unitPrice: net,
        vatRate: vat,
        vatLine,
        valueGross,
        originalQty: mov.qty,
        usedQty: roundMoney(usedQty),
        remainingQty,
        monthOpeningStock: monthStat?.openingStock ?? 0,
        monthUsed: monthStat?.used ?? 0,
        monthUsedValue: monthStat?.usedValue ?? 0,
      };
    })
    .sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );

  return {
    name: displayName,
    nameKey: materialNameKey(displayName),
    unit,
    qtyOnHand,
    months,
    openings,
  };
}
