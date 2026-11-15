import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Sale } from "@/lib/models/Sale";
import { Payment } from "@/lib/models/Payment";
import { Party } from "@/lib/models/Party";
import { roundMoney } from "@/lib/vat";
import { openReceivableMatch } from "@/lib/open-sales";

const TYPE_LABEL: Record<string, string> = {
  store: "Şube",
  wholesale: "Toptan",
  wholesale_teo: "Toptan TEO",
  person: "Şahıs",
};

/** Açık müşteri alacakları (satış − tahsilat) */
export async function GET() {
  const { error } = await requireSession();
  if (error) return error;

  try {
    await connectDb();

    // limit(400) eski açık borçları kesiyordu — sadece kalanı olanları çek
    const sales = await Sale.find(openReceivableMatch())
      .sort({ date: -1 })
      .populate("partyId", "name type")
      .populate("lines.productId", "name")
      .lean();

    const ids = sales.map((s) => s._id);
    const payments = await Payment.find({
      saleId: { $in: ids },
      direction: "receive",
    })
      .sort({ date: -1, createdAt: -1 })
      .lean();

    const lastBySale = new Map<string, (typeof payments)[number]>();
    for (const p of payments) {
      const key = String(p.saleId);
      if (!lastBySale.has(key)) lastBySale.set(key, p);
    }

    const openSales = sales
      .map((s) => {
        const total = roundMoney(s.totalRevenue ?? 0);
        const paid = roundMoney(s.paidAmount ?? 0);
        const remaining = roundMoney(total - paid);
        const party =
          s.partyId && typeof s.partyId === "object" && "name" in s.partyId
            ? (s.partyId as {
                _id?: unknown;
                name?: string;
                type?: string;
              })
            : null;
        const partyType = party?.type ?? "";
        const linesLabel = s.isOpening
          ? "Açılış alacağı"
          : (s.lines ?? [])
              .map((l: { productId?: unknown; qty?: number }) => {
                const name =
                  l.productId &&
                  typeof l.productId === "object" &&
                  "name" in l.productId
                    ? String((l.productId as { name?: string }).name ?? "?")
                    : "?";
                return `${name} × ${l.qty}`;
              })
              .join(" · ") || "—";

        const last = lastBySale.get(String(s._id));
        return {
          id: String(s._id),
          date: s.date,
          partyId: party?._id ? String(party._id) : "",
          partyName: party?.name ?? "—",
          partyType,
          partyTypeLabel: TYPE_LABEL[partyType] ?? (partyType || "Müşteri"),
          detail: linesLabel,
          isOpening: Boolean(s.isOpening),
          note: (s.note || "").trim(),
          lastPayment: last
            ? {
                date: last.date,
                amount: last.amount,
                method: last.method,
              }
            : null,
          total,
          paid,
          remaining,
        };
      })
      .filter(
        (x) => x.remaining > 0.0001 || (x.isOpening && x.remaining < -0.0001)
      );

    const customerBalances = await customerNets();

    const storeOpen = roundMoney(
      openSales
        .filter((s) => s.partyType === "store")
        .reduce((sum, s) => sum + s.remaining, 0)
    );
    const wholesaleOpen = roundMoney(
      openSales
        .filter((s) => s.partyType === "wholesale")
        .reduce((sum, s) => sum + s.remaining, 0)
    );
    const wholesaleTeoOpen = roundMoney(
      openSales
        .filter((s) => s.partyType === "wholesale_teo")
        .reduce((sum, s) => sum + s.remaining, 0)
    );
    const otherOpen = roundMoney(
      openSales
        .filter(
          (s) =>
            s.partyType !== "store" &&
            s.partyType !== "wholesale" &&
            s.partyType !== "wholesale_teo"
        )
        .reduce((sum, s) => sum + s.remaining, 0)
    );
    const combined = roundMoney(
      storeOpen + wholesaleOpen + wholesaleTeoOpen + otherOpen
    );

    const allItems = openSales.map((r) => ({
      id: r.id,
      date: r.date,
      kindLabel: r.partyTypeLabel,
      name: r.partyName,
      detail: r.detail,
      amount: r.remaining,
      note: r.isOpening
        ? `Açılış · brüt ${formatPlain(r.total)} · tahsil ${formatPlain(r.paid)}`
        : `Brüt ${formatPlain(r.total)} · tahsil ${formatPlain(r.paid)}`,
    }));

    const creditRows = await Party.find({
      active: true,
      saleCredit: { $gt: 0.0001 },
      type: { $in: ["store", "wholesale", "wholesale_teo", "person"] },
    })
      .select("name type saleCredit")
      .sort({ name: 1 })
      .lean();

    return NextResponse.json({
      credits: creditRows.map((p) => ({
        partyName: p.name,
        partyTypeLabel: TYPE_LABEL[p.type] ?? p.type,
        saleCredit: roundMoney(p.saleCredit ?? 0),
      })),
      totals: {
        storeOpen,
        wholesaleOpen,
        wholesaleTeoOpen,
        otherOpen,
        combined,
      },
      openSales,
      customerBalances,
      allItems,
    });
  } catch (e) {
    console.error("[receivables]", e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Alacaklar yüklenemedi" },
      { status: 500 }
    );
  }
}

function formatPlain(n: number) {
  return `${n.toFixed(2)} EUR`;
}

/** Hesap özeti ile aynı: tüm faturalar − kasaya giren tahsilat. Eksi = fazla tahsilat. */
async function customerNets() {
  const receivableTypes = ["store", "wholesale", "wholesale_teo", "person"];
  const [saleTotals, payTotals, parties] = await Promise.all([
    Sale.aggregate<{ _id: unknown; total: number }>([
      { $group: { _id: "$partyId", total: { $sum: "$totalRevenue" } } },
    ]),
    Payment.aggregate<{ _id: unknown; paid: number }>([
      {
        $match: {
          direction: "receive",
          partyId: { $exists: true, $ne: null },
        },
      },
      { $group: { _id: "$partyId", paid: { $sum: "$amount" } } },
    ]),
    Party.find({
      active: { $ne: false },
      type: { $in: receivableTypes },
    })
      .select("name type")
      .lean(),
  ]);

  const salesByParty = new Map(
    saleTotals.map((row) => [String(row._id), row.total ?? 0])
  );
  const paidByParty = new Map(
    payTotals.map((row) => [String(row._id), row.paid ?? 0])
  );

  return parties
    .map((party) => {
      const id = String(party._id);
      const total = roundMoney(salesByParty.get(id) ?? 0);
      const paid = roundMoney(paidByParty.get(id) ?? 0);
      const remaining = roundMoney(total - paid);
      const partyType = party.type ?? "";
      return {
        partyName: party.name?.trim() || "—",
        partyType,
        partyTypeLabel: TYPE_LABEL[partyType] ?? (partyType || "Müşteri"),
        total,
        paid,
        remaining,
      };
    })
    .filter((row) => Math.abs(row.remaining) > 0.0001)
    .sort((a, b) => a.partyName.localeCompare(b.partyName, "tr"));
}
