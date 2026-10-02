import { connectDb } from "@/lib/mongodb";
import { Sale } from "@/lib/models/Sale";
import { Purchase } from "@/lib/models/Purchase";
import { Payment, Expense } from "@/lib/models/Payment";
import { StockMovement } from "@/lib/models/StockMovement";
import { ActivityEvent } from "@/lib/models/ActivityEvent";
import { formatEur, formatQty } from "@/lib/utils";
import { grossFromNet, roundMoney } from "@/lib/vat";

export type ActivityKind =
  | "sale"
  | "purchase"
  | "payment"
  | "expense"
  | "stock"
  | "deletion"
  | "update";

export type ActivityItem = {
  id: string;
  kind: ActivityKind;
  kindLabel: string;
  at: Date;
  date: Date;
  title: string;
  detail: string;
  amount: number | null;
  href: string;
};

const KIND_LABEL: Record<ActivityKind, string> = {
  sale: "Satış",
  purchase: "Alım",
  payment: "Ödeme / tahsilat",
  expense: "Gider",
  stock: "Stok",
  deletion: "Silindi",
  update: "Düzeltme",
};

function partyName(partyId: unknown): string {
  if (partyId && typeof partyId === "object" && "name" in partyId) {
    return String((partyId as { name?: string }).name ?? "—");
  }
  return "—";
}

function materialLabel(materialId: unknown, code?: string): string {
  if (materialId && typeof materialId === "object" && "name" in materialId) {
    const m = materialId as { name?: string; unit?: string };
    const name = String(m.name ?? "—");
    return code ? `${code} · ${name}` : name;
  }
  return code || "—";
}

function stockTypeLabel(type: string): string {
  if (type === "opening") return "Açılış";
  if (type === "purchase") return "Alım girişi";
  if (type === "consume") return "Kullanım";
  if (type === "adjust") return "Düzeltme";
  return type;
}

/**
 * Son N kayıt: satış, alım, ödeme/tahsilat, gider, manuel stok + silinenler.
 * Satış/alıma bağlı otomatik stok hareketleri hariç (çift sayım olmasın).
 */
export async function getRecentActivity(limit = 100): Promise<ActivityItem[]> {
  await connectDb();
  const per = Math.max(limit, 50);

  const [sales, purchases, payments, expenses, stocks, events] =
    await Promise.all([
      Sale.find()
        .sort({ createdAt: -1 })
        .limit(per)
        .populate("partyId", "name")
        .select("date totalRevenue isOpening invoiced note partyId createdAt")
        .lean(),
      Purchase.find()
        .sort({ createdAt: -1 })
        .limit(per)
        .populate("partyId", "name")
        .select(
          "date totalGross invoiceNo isOpening note partyId createdAt"
        )
        .lean(),
      Payment.find()
        .sort({ createdAt: -1 })
        .limit(per)
        .populate("partyId", "name")
        .select("date direction amount method note partyId createdAt")
        .lean(),
      Expense.find()
        .sort({ createdAt: -1 })
        .limit(per)
        .populate("partyId", "name")
        .select(
          "date category description amountNet vatRate partyId createdAt"
        )
        .lean(),
      StockMovement.find({ saleId: null, purchaseId: null })
        .sort({ createdAt: -1 })
        .limit(per)
        .populate("materialId", "name unit")
        .select("date type qty unitPrice code note materialId createdAt")
        .lean(),
      ActivityEvent.find({ action: { $in: ["delete", "update"] } })
        .sort({ createdAt: -1 })
        .limit(per)
        .lean(),
    ]);

  const items: ActivityItem[] = [];

  for (const s of sales) {
    const name = partyName(s.partyId);
    const tags: string[] = [];
    if (s.isOpening) tags.push("açılış alacağı");
    if (s.invoiced === false) tags.push("faturasız");
    items.push({
      id: `sale-${String(s._id)}`,
      kind: "sale",
      kindLabel: KIND_LABEL.sale,
      at: new Date(s.createdAt as Date),
      date: new Date(s.date),
      title: name,
      detail:
        [tags.join(" · "), s.note].filter(Boolean).join(" — ") || "Tepsi satışı",
      amount: s.totalRevenue ?? 0,
      href: "/tepsi",
    });
  }

  for (const p of purchases) {
    const name = partyName(p.partyId);
    const tags: string[] = [];
    if (p.isOpening) tags.push("açılış borcu");
    if (p.invoiceNo) tags.push(`fatura ${p.invoiceNo}`);
    items.push({
      id: `purchase-${String(p._id)}`,
      kind: "purchase",
      kindLabel: KIND_LABEL.purchase,
      at: new Date(p.createdAt as Date),
      date: new Date(p.date),
      title: name,
      detail:
        [tags.join(" · "), p.note].filter(Boolean).join(" — ") ||
        "Alım faturası",
      amount: p.totalGross ?? 0,
      href: "/alimlar",
    });
  }

  for (const pay of payments) {
    const name = partyName(pay.partyId);
    const isReceive = pay.direction === "receive";
    const method = pay.method === "bank" ? "banka" : "nakit";
    items.push({
      id: `payment-${String(pay._id)}`,
      kind: "payment",
      kindLabel: isReceive ? "Tahsilat" : "Ödeme",
      at: new Date(pay.createdAt as Date),
      date: new Date(pay.date),
      title: name !== "—" ? name : isReceive ? "Tahsilat" : "Ödeme",
      detail: [method, pay.note].filter(Boolean).join(" · ") || method,
      amount: pay.amount ?? 0,
      href: "/kasa",
    });
  }

  for (const e of expenses) {
    const name = partyName(e.partyId);
    const gross = roundMoney(grossFromNet(e.amountNet ?? 0, e.vatRate ?? 0));
    items.push({
      id: `expense-${String(e._id)}`,
      kind: "expense",
      kindLabel: KIND_LABEL.expense,
      at: new Date(e.createdAt as Date),
      date: new Date(e.date),
      title: e.category || "Gider",
      detail:
        [e.description, name !== "—" ? name : ""].filter(Boolean).join(" · ") ||
        "Sabit gider",
      amount: gross,
      href: "/giderler",
    });
  }

  for (const m of stocks) {
    const mat = materialLabel(m.materialId, m.code);
    const unit =
      m.materialId && typeof m.materialId === "object" && "unit" in m.materialId
        ? String((m.materialId as { unit?: string }).unit ?? "")
        : "";
    const qtyAbs = Math.abs(m.qty ?? 0);
    items.push({
      id: `stock-${String(m._id)}`,
      kind: "stock",
      kindLabel: KIND_LABEL.stock,
      at: new Date(m.createdAt as Date),
      date: new Date(m.date),
      title: mat,
      detail: [stockTypeLabel(m.type), formatQty(m.qty ?? 0, unit), m.note]
        .filter(Boolean)
        .join(" · "),
      amount:
        m.unitPrice && qtyAbs
          ? Math.round(qtyAbs * m.unitPrice * 100) / 100
          : null,
      href: "/stok",
    });
  }

  for (const d of events) {
    const isUpdate = d.action === "update";
    items.push({
      id: `${isUpdate ? "update" : "deletion"}-${String(d._id)}`,
      kind: isUpdate ? "update" : "deletion",
      kindLabel: isUpdate ? KIND_LABEL.update : KIND_LABEL.deletion,
      at: new Date(d.createdAt as Date),
      date: new Date(d.entityDate ?? d.createdAt),
      title: d.title || "Kayıt",
      detail: d.detail || "Silindi",
      amount: d.amount ?? null,
      href: d.href || "/",
    });
  }

  items.sort((a, b) => b.at.getTime() - a.at.getTime());
  return items.slice(0, limit);
}

export function activityAmountLabel(item: ActivityItem): string | null {
  if (item.amount == null) return null;
  if (item.kind === "deletion") {
    return formatEur(item.amount);
  }
  if (item.kind === "payment") {
    return item.kindLabel === "Tahsilat"
      ? `+${formatEur(item.amount)}`
      : `−${formatEur(item.amount)}`;
  }
  return formatEur(item.amount);
}
