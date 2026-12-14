import { Schema, models, model } from "mongoose";
import { partyNameKey } from "@/lib/party-name";

export const PARTY_TYPES = [
  "supplier",
  "store",
  "wholesale",
  "wholesale_teo",
  "person",
  "staff",
] as const;

/** Açılış / açık borç girilebilen cariler */
export function isDebtPartyType(type: string) {
  return type === "supplier" || type === "person";
}

/** Açılış / açık alacak girilebilen cariler */
export function isReceivablePartyType(type: string) {
  return (
    type === "store" ||
    type === "wholesale" ||
    type === "wholesale_teo" ||
    type === "person"
  );
}

const PartySchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: PARTY_TYPES, required: true },
    /** AFM (vergi no) */
    code: { type: String, default: "" },
    /** Müşteri / cari kodu */
    customerCode: { type: String, default: "" },
    notes: { type: String, default: "" },
    /** Personel aylık maaş (EUR, net/brüt kullanıcıya bırakıldı) */
    salaryAmount: { type: Number, default: 0, min: 0 },
    /** Fazla maaş ödemesi; sonraki maaş borcundan düşülür */
    salaryCredit: { type: Number, default: 0, min: 0 },
    /** Fazla müşteri tahsilatı; sonraki sevkiyata düşülür */
    saleCredit: { type: Number, default: 0, min: 0 },
    /** Fazla tedarikçi ödemesi; sonraki alımdan düşülür */
    purchaseCredit: { type: Number, default: 0, min: 0 },
    /**
     * Kendi şube (Smyrni’ye ait). Franchise değil.
     * Tepsi = iç transfer; dükkân cirosu ayrı gelir.
     */
    owned: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

PartySchema.index({ type: 1, active: 1 });
PartySchema.index({ name: 1 });

if (process.env.NODE_ENV === "development" && models.Party) {
  delete models.Party;
}

export const Party = models.Party || model("Party", PartySchema);

/** Aktif cariler arasında aynı isim (büyük/küçük harf ve boşluk duyarsız). */
export async function activePartyNameTaken(name: string, excludeId?: string) {
  const key = partyNameKey(name);
  const rows = await Party.find({
    active: true,
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  })
    .select("name")
    .lean();
  return rows.find((p) => partyNameKey(p.name) === key)?.name ?? null;
}
