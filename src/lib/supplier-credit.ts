import { Purchase } from "@/lib/models/Purchase";
import { Party } from "@/lib/models/Party";
import { roundMoney } from "@/lib/vat";

/** Fazla ödemeyi diğer açık alımlara, kalanı tedarikçi avansına yazar. */
export async function settleSupplierExcess(
  partyId: string,
  excess: number,
  exceptPurchaseId?: string
) {
  let left = roundMoney(excess);
  let appliedToDebts = 0;
  if (left > 0.0001) {
    const purchases = await Purchase.find({
      partyId,
      ...(exceptPurchaseId ? { _id: { $ne: exceptPurchaseId } } : {}),
    }).sort({ date: 1, createdAt: 1 });

    for (const purchase of purchases) {
      if (left <= 0.0001) break;
      const rem = roundMoney(
        (purchase.totalGross ?? 0) - (purchase.paidAmount ?? 0)
      );
      if (rem <= 0.0001) continue;
      const take = roundMoney(Math.min(left, rem));
      purchase.paidAmount = roundMoney((purchase.paidAmount ?? 0) + take);
      await purchase.save();
      left = roundMoney(left - take);
      appliedToDebts = roundMoney(appliedToDebts + take);
    }
  }

  let purchaseCredit = 0;
  if (left > 0.0001) {
    const party = await Party.findByIdAndUpdate(
      partyId,
      { $inc: { purchaseCredit: left } },
      { new: true }
    );
    purchaseCredit = roundMoney(party?.purchaseCredit ?? left);
  } else {
    const party = await Party.findById(partyId).select("purchaseCredit").lean();
    purchaseCredit = roundMoney(party?.purchaseCredit ?? 0);
  }

  return {
    appliedToDebts,
    creditAdded: left > 0.0001 ? left : 0,
    purchaseCredit,
  };
}

/** Sonraki alımdan düşülecek avansı ayırır. */
export async function takeSupplierCredit(partyId: string, total: number) {
  const cap = roundMoney(Math.max(total, 0));
  if (cap <= 0.0001) return 0;
  const party = await Party.findById(partyId).select("purchaseCredit").lean();
  const credit = roundMoney(party?.purchaseCredit ?? 0);
  const applied = roundMoney(Math.min(credit, cap));
  if (applied <= 0.0001) return 0;
  const updated = await Party.findOneAndUpdate(
    { _id: partyId, purchaseCredit: { $gte: applied - 0.0001 } },
    { $inc: { purchaseCredit: -applied } }
  );
  return updated ? applied : 0;
}

export async function restoreSupplierCredit(partyId: string, amount: number) {
  const n = roundMoney(amount);
  if (n <= 0.0001) return;
  await Party.updateOne({ _id: partyId }, { $inc: { purchaseCredit: n } });
}
