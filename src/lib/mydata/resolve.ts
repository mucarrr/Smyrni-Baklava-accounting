import { Party } from "@/lib/models/Party";
import { Product } from "@/lib/models/Product";
import { MydataProductMap } from "@/lib/models/MydataProductMap";
import { Sale } from "@/lib/models/Sale";
import type { MydataInvoice, MydataInvoiceLine } from "./types";

const GR_LATIN: Record<string, string> = {
  α: "a",
  ά: "a",
  β: "v",
  γ: "g",
  δ: "d",
  ε: "e",
  έ: "e",
  ζ: "z",
  η: "i",
  ή: "i",
  θ: "th",
  ι: "i",
  ί: "i",
  ϊ: "i",
  ΐ: "i",
  κ: "k",
  λ: "l",
  μ: "m",
  ν: "n",
  ξ: "x",
  ο: "o",
  ό: "o",
  π: "p",
  ρ: "r",
  σ: "s",
  ς: "s",
  τ: "t",
  υ: "y",
  ύ: "y",
  ϋ: "y",
  ΰ: "y",
  φ: "f",
  χ: "h",
  ψ: "ps",
  ω: "o",
  ώ: "o",
};

function translitGreek(s: string) {
  return [...s.toLocaleLowerCase("el-GR")]
    .map((ch) => GR_LATIN[ch] ?? ch)
    .join("");
}

function normName(s: string) {
  return translitGreek(s)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("tr-TR")
    .replace(/[^a-z0-9ğüşıöç]+/gi, " ")
    .trim();
}

/** Basit isim benzerliği — öneri için */
function nameScore(a: string, b: string) {
  const na = normName(a);
  const nb = normName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 100;
  if (na.includes(nb) || nb.includes(na)) return 80;
  const ta = new Set(na.split(/\s+/).filter((t) => t.length > 2));
  const tb = new Set(nb.split(/\s+/).filter((t) => t.length > 2));
  if (!ta.size || !tb.size) return 0;
  let hit = 0;
  for (const t of ta) if (tb.has(t)) hit++;
  return Math.round((100 * hit) / Math.max(ta.size, tb.size));
}

export type ResolvedLine = {
  lineNumber: number;
  itemCode: string;
  description: string;
  qty: number;
  unitPrice: number;
  netValue: number;
  vatRate: number;
  productId: string | null;
  productName: string | null;
  suggestedProductId: string | null;
  suggestedProductName: string | null;
};

export type ResolvedInvoice = {
  invoice: MydataInvoice;
  alreadyImported: boolean;
  existingSaleId: string | null;
  party: {
    _id: string;
    name: string;
    type?: string;
    code?: string;
  } | null;
  lines: ResolvedLine[];
  unmappedCount: number;
};

export async function resolveInvoice(
  invoice: MydataInvoice
): Promise<ResolvedInvoice> {
  const existing = await Sale.findOne({ mydataMark: invoice.mark })
    .select("_id")
    .lean();

  const vat = (invoice.counterpartVat || "").trim();
  let partyDoc = vat
    ? await Party.findOne({
        code: vat,
        active: { $ne: false },
        type: { $in: ["store", "wholesale", "wholesale_teo", "person"] },
      })
        .select("name type code")
        .lean()
    : null;

  // AFM yoksa isimle zayıf eşleme deneme
  if (!partyDoc && invoice.counterpartName) {
    const candidates = await Party.find({
      active: { $ne: false },
      type: { $in: ["store", "wholesale", "wholesale_teo", "person"] },
    })
      .select("name type code")
      .lean();
    let best: (typeof candidates)[number] | null = null;
    let bestScore = 0;
    for (const c of candidates) {
      const sc = nameScore(invoice.counterpartName, c.name || "");
      if (sc > bestScore) {
        bestScore = sc;
        best = c;
      }
    }
    if (best && bestScore >= 70) partyDoc = best;
  }

  const codes = [
    ...new Set(
      invoice.lines.map((l) => l.code.trim()).filter(Boolean)
    ),
  ];
  const maps = codes.length
    ? await MydataProductMap.find({ itemCode: { $in: codes } })
        .populate("productId", "name")
        .lean()
    : [];
  const mapByCode = new Map(
    maps.map((m) => [
      m.itemCode,
      {
        productId: String(
          (m.productId as { _id?: unknown })?._id ?? m.productId
        ),
        productName:
          m.productId &&
          typeof m.productId === "object" &&
          "name" in m.productId
            ? String((m.productId as { name?: string }).name ?? "")
            : null,
      },
    ])
  );

  const products = await Product.find({ active: { $ne: false } })
    .select("name")
    .lean();

  const lines: ResolvedLine[] = invoice.lines.map((line: MydataInvoiceLine) => {
    const mapped = mapByCode.get(line.code.trim());
    let suggestedProductId: string | null = null;
    let suggestedProductName: string | null = null;
    if (!mapped) {
      let bestScore = 0;
      for (const p of products) {
        const sc = nameScore(line.description, p.name || "");
        if (sc > bestScore) {
          bestScore = sc;
          suggestedProductId = String(p._id);
          suggestedProductName = p.name || null;
        }
      }
      if (bestScore < 45) {
        suggestedProductId = null;
        suggestedProductName = null;
      }
    }
    return {
      lineNumber: line.lineNumber,
      itemCode: line.code,
      description: line.description,
      qty: line.qty,
      unitPrice: line.unitPrice,
      netValue: line.netValue,
      vatRate: line.vatRate,
      productId: mapped?.productId ?? null,
      productName: mapped?.productName ?? null,
      suggestedProductId,
      suggestedProductName,
    };
  });

  const unmappedCount = lines.filter((l) => !l.productId).length;

  return {
    invoice,
    alreadyImported: Boolean(existing),
    existingSaleId: existing ? String(existing._id) : null,
    party: partyDoc
      ? {
          _id: String(partyDoc._id),
          name: partyDoc.name,
          type: partyDoc.type,
          code: partyDoc.code,
        }
      : null,
    lines,
    unmappedCount,
  };
}

export async function upsertProductMaps(
  pairs: { itemCode: string; productId: string; description?: string }[]
) {
  for (const p of pairs) {
    const code = p.itemCode.trim();
    if (!code || !p.productId) continue;
    await MydataProductMap.findOneAndUpdate(
      { itemCode: code },
      {
        $set: {
          productId: p.productId,
          lastDescription: (p.description || "").trim(),
        },
      },
      { upsert: true }
    );
  }
}
