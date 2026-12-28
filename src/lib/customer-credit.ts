import { Sale } from "@/lib/models/Sale";
import { Party } from "@/lib/models/Party";
import { Payment } from "@/lib/models/Payment";
import { roundMoney } from "@/lib/vat";

export type SaleReceiveAllocation = { saleId: string; amount: number };

/** Tahsilatı açık satışlara FIFO uygular; kalanı avansa yazar. */
export async function applyReceiveToOpenSales(
  partyId: string,
  amount: number,
  exceptSaleId?: string
) {
  let left = roundMoney(amount);
  const allocations: SaleReceiveAllocation[] = [];
  if (left > 0.0001) {
    const sales = await Sale.find({
      partyId,
      ...(exceptSaleId ? { _id: { $ne: exceptSaleId } } : {}),
    }).sort({ date: 1, createdAt: 1 });

    for (const sale of sales) {
      if (left <= 0.0001) break;
      const rem = roundMoney((sale.totalRevenue ?? 0) - (sale.paidAmount ?? 0));
      if (rem <= 0.0001) continue;
      const take = roundMoney(Math.min(left, rem));
      sale.paidAmount = roundMoney((sale.paidAmount ?? 0) + take);
      await sale.save();
      allocations.push({ saleId: String(sale._id), amount: take });
      left = roundMoney(left - take);
    }
  }

  let saleCredit = 0;
  const creditAdded = left > 0.0001 ? left : 0;
  if (creditAdded > 0.0001) {
    const party = await Party.findByIdAndUpdate(
      partyId,
      { $inc: { saleCredit: creditAdded } },
      { new: true }
    );
    saleCredit = roundMoney(party?.saleCredit ?? creditAdded);
  } else {
    const party = await Party.findById(partyId).select("saleCredit").lean();
    saleCredit = roundMoney(party?.saleCredit ?? 0);
  }

  return {
    allocations,
    appliedToDebts: roundMoney(
      allocations.reduce((s, a) => s + a.amount, 0)
    ),
    creditAdded,
    saleCredit,
  };
}

/** applyReceiveToOpenSales tersine: paidAmount + avans geri al */
export async function reverseReceiveAllocations(
  partyId: string,
  allocations: SaleReceiveAllocation[],
  creditAdded = 0
) {
  for (const a of allocations) {
    const take = roundMoney(a.amount);
    if (take <= 0.0001) continue;
    const sale = await Sale.findById(a.saleId);
    if (!sale) continue;
    sale.paidAmount = roundMoney(
      Math.max(0, (sale.paidAmount ?? 0) - take)
    );
    await sale.save();
  }
  const credit = roundMoney(creditAdded);
  if (credit > 0.0001) {
    const party = await Party.findById(partyId);
    if (party) {
      party.saleCredit = roundMoney(
        Math.max(0, (party.saleCredit ?? 0) - credit)
      );
      await party.save();
    }
  }
}

/** Fazla tahsilatı diğer açık alacaklara, kalanı müşteri avansına yazar. */
export async function settleCustomerExcess(
  partyId: string,
  excess: number,
  exceptSaleId?: string
) {
  const r = await applyReceiveToOpenSales(partyId, excess, exceptSaleId);
  return {
    appliedToDebts: r.appliedToDebts,
    creditAdded: r.creditAdded,
    saleCredit: r.saleCredit,
  };
}

/** Sonraki sevkiyata düşülecek avansı ayırır. Kayıt tutmazsa geri yaz. */
export async function takeCustomerCredit(partyId: string, total: number) {
  const cap = roundMoney(Math.max(total, 0));
  if (cap <= 0.0001) return 0;
  const party = await Party.findById(partyId).select("saleCredit").lean();
  const credit = roundMoney(party?.saleCredit ?? 0);
  const applied = roundMoney(Math.min(credit, cap));
  if (applied <= 0.0001) return 0;
  const updated = await Party.findOneAndUpdate(
    { _id: partyId, saleCredit: { $gte: applied - 0.0001 } },
    { $inc: { saleCredit: -applied } }
  );
  return updated ? applied : 0;
}

/** Açılış avansı farkı. Artı = müşteri lehine avans ekler, eksi = düşer. */
export async function adjustOpeningCredit(partyId: string, delta: number) {
  const n = roundMoney(delta);
  if (Math.abs(n) < 0.0001) return;
  if (n > 0) {
    await Party.updateOne({ _id: partyId }, { $inc: { saleCredit: n } });
    return;
  }
  const updated = await Party.findOneAndUpdate(
    { _id: partyId, saleCredit: { $gte: roundMoney(-n) - 0.0001 } },
    { $inc: { saleCredit: n } }
  );
  if (!updated) {
    throw new Error("Avans sonraki sevkiyata düşülmüş, tutar küçültülemez");
  }
}

export async function restoreCustomerCredit(partyId: string, amount: number) {
  const n = roundMoney(amount);
  if (n <= 0.0001) return;
  await Party.updateOne({ _id: partyId }, { $inc: { saleCredit: n } });
}

function creditFromNote(note: string) {
  const m = String(note || "").match(/avans\s+([0-9]+(?:[.,][0-9]+)?)\s+EUR/i);
  if (!m) return 0;
  return roundMoney(Number(m[1].replace(",", ".")));
}

/**
 * Tahsilatları baştan dağıtır. Satış silinince FIFO paidAmount diğer
 * faturalarda kalmasın diye kullanılır.
 */
export async function reallocatePartyReceives(partyId: string) {
  const sales = await Sale.find({ partyId }).sort({ createdAt: 1, date: 1 });
  const payments = await Payment.find({
    partyId,
    direction: "receive",
  }).sort({ createdAt: 1, date: 1 });

  let pool = 0;
  for (const sale of sales) {
    if (sale.isOpening && (sale.totalRevenue ?? 0) < -0.0001) {
      pool = roundMoney(pool + -(sale.totalRevenue ?? 0));
    }
    sale.paidAmount = 0;
  }

  type Ev = {
    at: number;
    kind: "sale" | "pay";
    sale?: (typeof sales)[number];
    pay?: (typeof payments)[number];
  };
  const events: Ev[] = [
    ...sales.map((sale) => ({
      at: +new Date(sale.createdAt),
      kind: "sale" as const,
      sale,
    })),
    ...payments.map((pay) => ({
      at: +new Date(pay.createdAt),
      kind: "pay" as const,
      pay,
    })),
  ].sort((a, b) => a.at - b.at || (a.kind === "sale" ? -1 : 1));

  const byId = new Map(sales.map((s) => [String(s._id), s]));

  for (const ev of events) {
    if (ev.kind === "sale" && ev.sale) {
      const sale = ev.sale;
      const total = roundMoney(sale.totalRevenue ?? 0);
      if (total < -0.0001) continue;
      const want = creditFromNote(sale.note || "");
      const take = roundMoney(
        Math.min(pool, Math.max(total, 0), Math.max(want, 0))
      );
      if (take > 0.0001) {
        sale.paidAmount = take;
        pool = roundMoney(pool - take);
      }
      continue;
    }
    if (ev.kind !== "pay" || !ev.pay) continue;

    let left = roundMoney(ev.pay.amount ?? 0);
    const sid = ev.pay.saleId ? String(ev.pay.saleId) : "";
    if (sid && byId.has(sid)) {
      const sale = byId.get(sid)!;
      const rem = roundMoney(
        (sale.totalRevenue ?? 0) - (sale.paidAmount ?? 0)
      );
      const take = roundMoney(Math.min(left, Math.max(rem, 0)));
      sale.paidAmount = roundMoney((sale.paidAmount ?? 0) + take);
      left = roundMoney(left - take);
    }
    if (left > 0.0001) {
      const ordered = [...sales].sort(
        (a, b) =>
          +new Date(a.date) - +new Date(b.date) ||
          +new Date(a.createdAt) - +new Date(b.createdAt)
      );
      for (const sale of ordered) {
        if (left <= 0.0001) break;
        if (sid && String(sale._id) === sid) continue;
        const rem = roundMoney(
          (sale.totalRevenue ?? 0) - (sale.paidAmount ?? 0)
        );
        if (rem <= 0.0001) continue;
        const take = roundMoney(Math.min(left, rem));
        sale.paidAmount = roundMoney((sale.paidAmount ?? 0) + take);
        left = roundMoney(left - take);
      }
    }
    if (left > 0.0001) pool = roundMoney(pool + left);
  }

  for (const sale of sales) await sale.save();
  await Party.updateOne({ _id: partyId }, { $set: { saleCredit: pool } });
}
