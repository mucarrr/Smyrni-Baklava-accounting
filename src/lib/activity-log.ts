import { ActivityEvent } from "@/lib/models/ActivityEvent";

export type DeletionEntityKind =
  | "sale"
  | "purchase"
  | "payment"
  | "expense"
  | "stock"
  | "party"
  | "product"
  | "other";

const ENTITY_LABEL: Record<DeletionEntityKind, string> = {
  sale: "Satış",
  purchase: "Alım",
  payment: "Ödeme / tahsilat",
  expense: "Gider",
  stock: "Stok",
  party: "Cari",
  product: "Ürün",
  other: "Kayıt",
};

async function writeActivity(
  action: "delete" | "update",
  verb: string,
  input: {
    entityKind: DeletionEntityKind;
    title: string;
    detail?: string;
    amount?: number | null;
    href?: string;
    entityDate?: Date | string | null;
  }
) {
  try {
    const entityLabel = ENTITY_LABEL[input.entityKind] ?? "Kayıt";
    const extra = (input.detail || "").trim();
    await ActivityEvent.create({
      action,
      entityKind: input.entityKind,
      title: input.title.trim() || entityLabel,
      detail: extra
        ? `${verb} · ${entityLabel} · ${extra}`
        : `${verb} · ${entityLabel}`,
      amount: input.amount ?? null,
      href: input.href || "/",
      entityDate: input.entityDate ? new Date(input.entityDate) : new Date(),
    });
  } catch {
    // Aktivite logu kritik değil — asıl işlemi bozma
  }
}

/** Silinen kaydı son hareketler listesine yazar (best-effort). */
export async function logDeletion(input: {
  entityKind: DeletionEntityKind;
  title: string;
  detail?: string;
  amount?: number | null;
  href?: string;
  entityDate?: Date | string | null;
}) {
  await writeActivity("delete", "Silindi", input);
}

/** Tutar düzeltmesini son hareketlere yazar (best-effort). */
export async function logUpdate(input: {
  entityKind: DeletionEntityKind;
  title: string;
  detail?: string;
  amount?: number | null;
  href?: string;
  entityDate?: Date | string | null;
}) {
  await writeActivity("update", "Düzeltildi", input);
}
