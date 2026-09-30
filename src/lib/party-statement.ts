import { Types } from "mongoose";
import { Party } from "@/lib/models/Party";
import { Sale } from "@/lib/models/Sale";
import { Payment } from "@/lib/models/Payment";
import { Product } from "@/lib/models/Product";
import { roundMoney, grossFromNet } from "@/lib/vat";

export const PARTY_TYPE_LABEL: Record<string, string> = {
  store: "Şube",
  wholesale: "Toptan",
  wholesale_teo: "Toptan TEO",
  person: "Şahıs",
  supplier: "Tedarikçi",
  staff: "Personel",
};

export type PartyStatement = {
  party: {
    id: string;
    name: string;
    type: string;
    typeLabel: string;
    customerCode: string;
    code: string;
  };
  from: string;
  to: string;
  openingBalance: number;
  /** Dönem satışları (açılış alacağı dahil) — bakiye için */
  periodSalesTotal: number;
  /** Dönem ciro (açılış alacağı hariç) — kar-zarar ile aynı tanım */
  periodCiroTotal: number;
  /** Dönemde girilen açılış alacağı */
  periodOpeningSalesTotal: number;
  periodPaidTotal: number;
  closingBalance: number;
  sales: {
    id: string;
    date: Date;
    isOpening?: boolean;
    totalRevenue: number;
    totalNet: number;
    paidAmount: number;
    lines: {
      productName: string;
      unit: string;
      qty: number;
      unitPrice: number;
      vatRate: number;
      lineNet: number;
      lineTotal: number;
    }[];
    linesLabel: string;
  }[];
  payments: {
    id: string;
    date: Date;
    amount: number;
    method: string;
    methodLabel: string;
    note: string;
    saleId: string;
  }[];
  daily: {
    dateKey: string;
    salesTotal: number;
    paidTotal: number;
    sales: PartyStatement["sales"];
    payments: PartyStatement["payments"];
  }[];
};

function dayStart(dateStr: string) {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

function dayEnd(dateStr: string) {
  return new Date(`${dateStr}T23:59:59.999Z`);
}

function dayKey(d: Date | string) {
  const x = new Date(d);
  const y = x.getUTCFullYear();
  const m = String(x.getUTCMonth() + 1).padStart(2, "0");
  const day = String(x.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export async function buildPartyStatement(
  party: {
    _id: unknown;
    name: string;
    type: string;
    customerCode?: string;
    code?: string;
  },
  from: string,
  to: string
): Promise<PartyStatement> {
  const partyOid = new Types.ObjectId(String(party._id));
  const start = dayStart(from);
  const end = dayEnd(to);

  const [salesBefore, paymentsBefore, salesInPeriod, paymentsInPeriod] =
    await Promise.all([
      Sale.find({ partyId: partyOid, date: { $lt: start } })
        .select("totalRevenue")
        .lean(),
      Payment.find({
        partyId: partyOid,
        direction: "receive",
        date: { $lt: start },
      })
        .select("amount")
        .lean(),
      Sale.find({ partyId: partyOid, date: { $gte: start, $lte: end } })
        .sort({ date: 1, createdAt: 1 })
        .populate("lines.productId", "name unit")
        .lean(),
      Payment.find({
        partyId: partyOid,
        direction: "receive",
        date: { $gte: start, $lte: end },
      })
        .sort({ date: 1, createdAt: 1 })
        .lean(),
    ]);

  const openingSales = roundMoney(
    salesBefore.reduce((s, x) => s + (x.totalRevenue ?? 0), 0)
  );
  const openingPaid = roundMoney(
    paymentsBefore.reduce((s, x) => s + (x.amount ?? 0), 0)
  );
  const openingBalance = roundMoney(openingSales - openingPaid);

  const sales = salesInPeriod.map((s) => {
    const isOpening = Boolean((s as { isOpening?: boolean }).isOpening);
    const lines = isOpening
      ? []
      : (s.lines ?? []).map((l: {
          productId?: unknown;
          qty?: number;
          unitPrice?: number;
          vatRate?: number;
        }) => {
          const prod =
            l.productId &&
            typeof l.productId === "object" &&
            "name" in l.productId
              ? (l.productId as { name?: string; unit?: string })
              : null;
          const qty = l.qty ?? 0;
          const unitPrice = l.unitPrice ?? 0;
          const vatRate =
            l.vatRate === 0 || l.vatRate === 0.24 ? l.vatRate : 0.13;
          const lineNet = roundMoney(qty * unitPrice);
          return {
            productName: prod?.name ?? "?",
            unit: prod?.unit ?? "",
            qty,
            unitPrice,
            vatRate,
            lineNet,
            lineTotal: grossFromNet(lineNet, vatRate),
          };
        });
    return {
      id: String(s._id),
      date: s.date,
      isOpening,
      totalRevenue: roundMoney(s.totalRevenue ?? 0),
      totalNet: roundMoney(
        (s as { totalNet?: number }).totalNet ??
          (isOpening
            ? s.totalRevenue ?? 0
            : lines.reduce(
                (sum: number, l: { lineNet: number }) => sum + l.lineNet,
                0
              ))
      ),
      paidAmount: roundMoney(s.paidAmount ?? 0),
      lines: isOpening
        ? [
            {
              productName: "Açılış alacağı",
              unit: "",
              qty: 1,
              unitPrice: roundMoney(s.totalRevenue ?? 0),
              vatRate: 0,
              lineNet: roundMoney(s.totalRevenue ?? 0),
              lineTotal: roundMoney(s.totalRevenue ?? 0),
            },
          ]
        : lines,
      linesLabel: isOpening
        ? "Açılış alacağı"
        : lines.map((l: { productName: string; qty: number }) => `${l.productName} × ${l.qty}`).join(" · "),
    };
  });

  const payments = paymentsInPeriod.map((p) => ({
    id: String(p._id),
    date: p.date,
    amount: roundMoney(p.amount ?? 0),
    method: p.method === "bank" ? "bank" : "cash",
    methodLabel: p.method === "bank" ? "Banka" : "Nakit",
    note: (p.note || "").trim() || "Tahsilat",
    saleId: p.saleId ? String(p.saleId) : "",
  }));

  const periodSalesTotal = roundMoney(
    sales.reduce((s, x) => s + x.totalRevenue, 0)
  );
  const periodOpeningSalesTotal = roundMoney(
    sales
      .filter((x) => x.isOpening)
      .reduce((s, x) => s + x.totalRevenue, 0)
  );
  const periodCiroTotal = roundMoney(
    periodSalesTotal - periodOpeningSalesTotal
  );
  const periodPaidTotal = roundMoney(
    payments.reduce((s, x) => s + x.amount, 0)
  );
  const closingBalance = roundMoney(
    openingBalance + periodSalesTotal - periodPaidTotal
  );

  type DayBucket = {
    dateKey: string;
    salesTotal: number;
    paidTotal: number;
    sales: typeof sales;
    payments: typeof payments;
  };
  const byDay = new Map<string, DayBucket>();

  for (const s of sales) {
    const key = dayKey(s.date);
    const cur = byDay.get(key) ?? {
      dateKey: key,
      salesTotal: 0,
      paidTotal: 0,
      sales: [],
      payments: [],
    };
    cur.salesTotal = roundMoney(
      cur.salesTotal + (s.isOpening ? 0 : s.totalRevenue)
    );
    cur.sales.push(s);
    byDay.set(key, cur);
  }
  for (const p of payments) {
    const key = dayKey(p.date);
    const cur = byDay.get(key) ?? {
      dateKey: key,
      salesTotal: 0,
      paidTotal: 0,
      sales: [],
      payments: [],
    };
    cur.paidTotal = roundMoney(cur.paidTotal + p.amount);
    cur.payments.push(p);
    byDay.set(key, cur);
  }

  const daily = Array.from(byDay.values()).sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey)
  );

  return {
    party: {
      id: String(party._id),
      name: party.name,
      type: party.type,
      typeLabel: PARTY_TYPE_LABEL[party.type] ?? party.type,
      customerCode: party.customerCode ?? "",
      code: party.code ?? "",
    },
    from,
    to,
    openingBalance,
    periodSalesTotal,
    periodCiroTotal,
    periodOpeningSalesTotal,
    periodPaidTotal,
    closingBalance,
    sales,
    payments,
    daily,
  };
}

export async function buildStatementsForScope(
  scope: "all" | "store" | "wholesale" | "wholesale_teo" | "person" | "one",
  from: string,
  to: string,
  partyId?: string
) {
  const types =
    scope === "all"
      ? ["store", "wholesale", "wholesale_teo", "person"]
      : scope === "one"
        ? null
        : [scope];

  let parties;
  if (scope === "one") {
    if (!partyId || !Types.ObjectId.isValid(partyId)) {
      throw new Error("Müşteri seç");
    }
    const p = await Party.findById(partyId).lean();
    if (!p || p.active === false) throw new Error("Cari bulunamadı");
    parties = [p];
  } else {
    parties = await Party.find({
      type: { $in: types! },
      active: true,
    })
      .sort({ type: 1, name: 1 })
      .lean();
  }

  const statements: PartyStatement[] = [];
  for (const p of parties) {
    statements.push(await buildPartyStatement(p, from, to));
  }

  const scopeLabel =
    scope === "all"
      ? "Tümü (şube + toptan + toptan TEO + şahıs)"
      : scope === "store"
        ? "Şubeler"
        : scope === "wholesale"
          ? "Toptan"
          : scope === "wholesale_teo"
            ? "Toptan TEO"
            : scope === "person"
              ? "Şahıs"
              : statements[0]?.party.name ?? "Müşteri";

  return { scope, scopeLabel, from, to, statements };
}
