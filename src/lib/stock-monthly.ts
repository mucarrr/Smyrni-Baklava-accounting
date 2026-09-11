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

/** Tek kodun hareketlerinden aylık özet */
function buildMonths(movements: LeanMov[]): Map<string, MonthStat> {
  const map = new Map<string, MonthStat>();
  if (!movements.length) return map;

  const sorted = [...movements].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );
  const first = new Date(sorted[0].date);
  const now = new Date();
  let cursor = firstOfMonth(first.getFullYear(), first.getMonth());
  const end = firstOfMonth(now.getFullYear(), now.getMonth());

  while (cursor <= end) {
    const next = addMonths(cursor, 1);
    let openingStock = 0;
    let used = 0;
    let usedValue = 0;

    for (const mov of sorted) {
      const t = new Date(mov.date).getTime();
      if (t < cursor.getTime()) {
        openingStock += mov.qty;
      } else if (t < next.getTime()) {
        if (mov.type === "consume") {
          const q = Math.abs(mov.qty);
          const rate = mov.vatRate ?? 0;
          const net = mov.unitPrice ?? 0;
          used += q;
          usedValue += q * grossFromNet(net, rate);
        }
      }
    }

    const mk = monthKey(cursor);
    map.set(mk, {
      month: mk,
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

  return map;
}

/** Ürün ayrıntı — aylık kullanım kod bazında (toplam değil) */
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

  const resolveCode = (mov: LeanMov) => {
    const mat = materialById.get(String(mov.materialId));
    return materialCodeKey(mov.code || mat?.code);
  };

  /** kod → hareketler */
  const byCode = new Map<string, LeanMov[]>();
  for (const mov of movements) {
    const mat = materialById.get(String(mov.materialId));
    if (mov.vatRate == null && mat?.vatRate != null) {
      mov.vatRate = mat.vatRate;
    }
    const ck = resolveCode(mov);
    const list = byCode.get(ck) ?? [];
    list.push(mov);
    byCode.set(ck, list);
  }

  /** kod → (ay → istatistik) */
  const monthsByCode = new Map<string, Map<string, MonthStat>>();
  for (const [ck, list] of byCode) {
    monthsByCode.set(ck, buildMonths(list));
  }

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
      const codeRaw = (mov.code || mat?.code || "").trim() || "—";
      const ck = materialCodeKey(codeRaw);
      const vat = mov.vatRate ?? mat?.vatRate ?? 0;
      const net = mov.unitPrice ?? 0;
      const vatLine = roundMoney(remainingQty * vatAmount(net, vat));
      const valueGross = roundMoney(remainingQty * grossFromNet(net, vat));
      const mk = monthKey(new Date(mov.date));
      const monthStat = monthsByCode.get(ck)?.get(mk);
      return {
        _id: String(mov._id),
        date: mov.date,
        code: codeRaw,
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
    openings,
  };
}
