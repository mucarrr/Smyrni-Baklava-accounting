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

/** Ürün ayrıntı — girişler + kod×ay kullanım dökümü */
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

  const displayCodeOf = (ck: string, mov?: LeanMov) => {
    if (ck === "_") return "—";
    if (mov?.code?.trim()) return mov.code.trim();
    return ck;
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

  /** Aylık kullanım satırları: her kod × ay ayrı (toplam yok) */
  const monthlyUsage: {
    month: string;
    label: string;
    code: string;
    openingStock: number;
    used: number;
    usedValue: number;
  }[] = [];

  for (const [ck, monthMap] of monthsByCode) {
    const sample = byCode.get(ck)?.[0];
    const codeLabel = displayCodeOf(ck, sample);
    for (const stat of monthMap.values()) {
      if (stat.used <= 0 && stat.openingStock === 0) continue;
      monthlyUsage.push({
        month: stat.month,
        label: stat.label,
        code: codeLabel,
        openingStock: stat.openingStock,
        used: stat.used,
        usedValue: stat.usedValue,
      });
    }
  }

  monthlyUsage.sort((a, b) => {
    if (a.month !== b.month) return b.month.localeCompare(a.month);
    return a.code.localeCompare(b.code, "tr");
  });

  const usedByOpening = new Map<string, number>();
  for (const mov of movements) {
    if (mov.type !== "consume" || !mov.sourceMovementId) continue;
    const src = String(mov.sourceMovementId);
    usedByOpening.set(src, (usedByOpening.get(src) ?? 0) + Math.abs(mov.qty));
  }

  /** satır bazında ay ay kullanım (o açılıştan düşülenler) */
  const usedByOpeningMonth = new Map<
    string,
    { month: string; label: string; used: number; usedValue: number }[]
  >();
  for (const mov of movements) {
    if (mov.type !== "consume" || !mov.sourceMovementId) continue;
    const src = String(mov.sourceMovementId);
    const d = new Date(mov.date);
    const mk = monthKey(d);
    const label = firstOfMonth(d.getFullYear(), d.getMonth()).toLocaleDateString(
      "tr-TR",
      { month: "long", year: "numeric" }
    );
    const q = Math.abs(mov.qty);
    const rate = mov.vatRate ?? 0;
    const net = mov.unitPrice ?? 0;
    const list = usedByOpeningMonth.get(src) ?? [];
    const existing = list.find((x) => x.month === mk);
    if (existing) {
      existing.used = roundMoney(existing.used + q);
      existing.usedValue = roundMoney(
        existing.usedValue + q * grossFromNet(net, rate)
      );
    } else {
      list.push({
        month: mk,
        label,
        used: roundMoney(q),
        usedValue: roundMoney(q * grossFromNet(net, rate)),
      });
    }
    usedByOpeningMonth.set(src, list);
  }

  const openings = movements
    .filter((m) => m.type === "opening" || m.type === "purchase")
    .map((mov) => {
      const mat = materialById.get(String(mov.materialId));
      const usedQty = usedByOpening.get(String(mov._id)) ?? 0;
      const remainingQty = Math.max(0, roundMoney(mov.qty - usedQty));
      const codeRaw = (mov.code || mat?.code || "").trim() || "—";
      const vat = mov.vatRate ?? mat?.vatRate ?? 0;
      const net = mov.unitPrice ?? 0;
      const vatLine = roundMoney(remainingQty * vatAmount(net, vat));
      const valueGross = roundMoney(remainingQty * grossFromNet(net, vat));
      const usageByMonth = (usedByOpeningMonth.get(String(mov._id)) ?? []).sort(
        (a, b) => b.month.localeCompare(a.month)
      );
      return {
        _id: String(mov._id),
        type: mov.type,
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
        usageByMonth,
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
    monthlyUsage,
  };
}
