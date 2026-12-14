import { Party } from "@/lib/models/Party";
import { Material } from "@/lib/models/Material";
import { MydataMaterialMap } from "@/lib/models/MydataMaterialMap";
import { Purchase } from "@/lib/models/Purchase";
import type { MydataInvoice, MydataInvoiceLine } from "./types";

function translitGreek(s: string) {
  const map: Record<string, string> = {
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
  return [...s.toLocaleLowerCase("el-GR")]
    .map((ch) => map[ch] ?? ch)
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

/** Alım tarafı için KDV: sistemde 0 / 0.13 / 0.24 */
export function clampPurchaseVat(rate: number): 0 | 0.13 | 0.24 {
  if (rate <= 0.001) return 0;
  if (Math.abs(rate - 0.24) < 0.02) return 0.24;
  return 0.13;
}

export type ResolvedPurchaseLine = {
  lineNumber: number;
  itemCode: string;
  description: string;
  qty: number;
  unitPrice: number;
  netValue: number;
  vatRate: 0 | 0.13 | 0.24;
  materialId: string | null;
  materialName: string | null;
  suggestedMaterialId: string | null;
  suggestedMaterialName: string | null;
};

export type ResolvedPurchaseInvoice = {
  invoice: MydataInvoice;
  alreadyImported: boolean;
  existingPurchaseId: string | null;
  party: {
    _id: string;
    name: string;
    type?: string;
    code?: string;
  } | null;
  lines: ResolvedPurchaseLine[];
  unmappedCount: number;
};

export async function resolvePurchaseInvoice(
  invoice: MydataInvoice
): Promise<ResolvedPurchaseInvoice> {
  const existing = await Purchase.findOne({ mydataMark: invoice.mark })
    .select("_id")
    .lean();

  const vat = (invoice.issuerVat || "").trim();
  let partyDoc = vat
    ? await Party.findOne({
        code: vat,
        active: { $ne: false },
        type: "supplier",
      })
        .select("name type code")
        .lean()
    : null;

  if (!partyDoc && invoice.issuerName) {
    const candidates = await Party.find({
      active: { $ne: false },
      type: "supplier",
    })
      .select("name type code")
      .lean();
    let best: (typeof candidates)[number] | null = null;
    let bestScore = 0;
    for (const c of candidates) {
      const sc = nameScore(invoice.issuerName, c.name || "");
      if (sc > bestScore) {
        bestScore = sc;
        best = c;
      }
    }
    if (best && bestScore >= 70) partyDoc = best;
  }

  const codes = [
    ...new Set(invoice.lines.map((l) => l.code.trim()).filter(Boolean)),
  ];
  const maps = codes.length
    ? await MydataMaterialMap.find({ itemCode: { $in: codes } })
        .populate("materialId", "name")
        .lean()
    : [];
  const mapByCode = new Map(
    maps.map((m) => [
      m.itemCode,
      {
        materialId: String(
          (m.materialId as { _id?: unknown })?._id ?? m.materialId
        ),
        materialName:
          m.materialId &&
          typeof m.materialId === "object" &&
          "name" in m.materialId
            ? String((m.materialId as { name?: string }).name ?? "")
            : null,
      },
    ])
  );

  const materials = await Material.find({ active: { $ne: false } })
    .select("name code")
    .lean();

  const lines: ResolvedPurchaseLine[] = invoice.lines.map(
    (line: MydataInvoiceLine) => {
      const mapped = mapByCode.get(line.code.trim());
      let suggestedMaterialId: string | null = null;
      let suggestedMaterialName: string | null = null;
      if (!mapped) {
        // önce material.code birebir
        const byCode = materials.find(
          (mat) =>
            (mat.code || "").trim() &&
            (mat.code || "").trim() === line.code.trim()
        );
        if (byCode) {
          suggestedMaterialId = String(byCode._id);
          suggestedMaterialName = byCode.name || null;
        } else {
          let bestScore = 0;
          for (const mat of materials) {
            const sc = nameScore(line.description, mat.name || "");
            if (sc > bestScore) {
              bestScore = sc;
              suggestedMaterialId = String(mat._id);
              suggestedMaterialName = mat.name || null;
            }
          }
          if (bestScore < 45) {
            suggestedMaterialId = null;
            suggestedMaterialName = null;
          }
        }
      }
      return {
        lineNumber: line.lineNumber,
        itemCode: line.code,
        description: line.description,
        qty: line.qty,
        unitPrice: line.unitPrice,
        netValue: line.netValue,
        vatRate: clampPurchaseVat(line.vatRate),
        materialId: mapped?.materialId ?? null,
        materialName: mapped?.materialName ?? null,
        suggestedMaterialId,
        suggestedMaterialName,
      };
    }
  );

  return {
    invoice,
    alreadyImported: Boolean(existing),
    existingPurchaseId: existing ? String(existing._id) : null,
    party: partyDoc
      ? {
          _id: String(partyDoc._id),
          name: partyDoc.name,
          type: partyDoc.type,
          code: partyDoc.code,
        }
      : null,
    lines,
    unmappedCount: lines.filter((l) => !l.materialId).length,
  };
}

export async function upsertMaterialMaps(
  pairs: { itemCode: string; materialId: string; description?: string }[]
) {
  for (const p of pairs) {
    const code = p.itemCode.trim();
    if (!code || !p.materialId) continue;
    await MydataMaterialMap.findOneAndUpdate(
      { itemCode: code },
      {
        $set: {
          materialId: p.materialId,
          lastDescription: (p.description || "").trim(),
        },
      },
      { upsert: true }
    );
  }
}
