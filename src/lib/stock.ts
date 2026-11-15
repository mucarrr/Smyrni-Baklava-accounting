import { Types } from "mongoose";
import { Material } from "@/lib/models/Material";
import { StockMovement } from "@/lib/models/StockMovement";
import { Recipe } from "@/lib/models/Product";
import { roundMoney, vatAmount } from "@/lib/vat";

type MovementInput = {
  materialId: string | Types.ObjectId;
  type: "opening" | "purchase" | "consume" | "adjust";
  qty: number;
  unitPrice?: number;
  vatRate?: number;
  date: Date;
  note?: string;
  code?: string;
  expiryDate?: Date;
  sourceMovementId?: string | Types.ObjectId;
  partyId?: string | Types.ObjectId;
  purchaseId?: string | Types.ObjectId;
  saleId?: string | Types.ObjectId;
};

/** Stok hareketi yazar; alımda lastPurchasePrice günceller */
export async function applyStockMovement(input: MovementInput) {
  const material = await Material.findById(input.materialId);
  if (!material) throw new Error("Hammadde bulunamadı");

  const qty = input.qty;
  if (qty === 0) throw new Error("Miktar 0 olamaz");

  if (material.qtyOnHand + qty < -0.0001) {
    throw new Error(
      `Yetersiz stok: ${material.name} (kalan ${material.qtyOnHand})`
    );
  }

  if (input.type === "consume" && input.sourceMovementId) {
    const source = await StockMovement.findById(input.sourceMovementId);
    if (!source || (source.type !== "opening" && source.type !== "purchase")) {
      throw new Error("Kaynak stok satırı bulunamadı");
    }
    if (String(source.materialId) !== String(material._id)) {
      throw new Error("Satır bu hammaddeye ait değil");
    }
    const prior = await StockMovement.find({
      type: "consume",
      sourceMovementId: source._id,
    }).lean();
    const used = prior.reduce((s, m) => s + Math.abs(m.qty), 0);
    const remaining = roundMoney(source.qty - used);
    const need = Math.abs(qty);
    if (need > remaining + 0.0001) {
      throw new Error(
        `Kalan miktardan fazla olamaz (kalan: ${remaining})`
      );
    }
  }

  material.qtyOnHand = roundMoney(material.qtyOnHand + qty);

  const unitPrice = input.unitPrice ?? material.lastPurchasePrice ?? 0;
  if (input.type === "purchase" || input.type === "opening") {
    if (unitPrice > 0) material.lastPurchasePrice = unitPrice;
  }

  const code = (input.code ?? material.code ?? "").trim();
  if (input.type === "opening" && code && !material.code) {
    material.code = code;
  }

  await material.save();

  return StockMovement.create({
    materialId: material._id,
    type: input.type,
    qty,
    unitPrice,
    vatRate: input.vatRate ?? material.vatRate,
    date: input.date,
    note: input.note ?? "",
    code,
    expiryDate: input.expiryDate,
    sourceMovementId: input.sourceMovementId,
    partyId: input.partyId,
    purchaseId: input.purchaseId,
    saleId: input.saleId,
  });
}

/** Açılış / alım satırı düzenle — sadece manuel alanlar */
export async function updateOpeningMovement(
  id: string,
  patch: {
    date: Date;
    qty: number;
    unitPrice: number;
    code?: string;
    expiryDate?: Date | null;
  }
) {
  const mov = await StockMovement.findById(id);
  if (!mov || (mov.type !== "opening" && mov.type !== "purchase")) {
    throw new Error("Stok giriş satırı bulunamadı");
  }

  const qty = Math.abs(patch.qty);
  if (!(qty > 0)) throw new Error("Miktar 0’dan büyük olmalı");
  if (patch.unitPrice < 0) throw new Error("Birim fiyat geçersiz");

  const consumes = await StockMovement.find({
    type: "consume",
    sourceMovementId: mov._id,
  }).lean();
  const used = consumes.reduce((s, m) => s + Math.abs(m.qty), 0);
  if (qty + 0.0001 < used) {
    throw new Error(
      `Giriş miktarı kullanılanın altına inemez (kullanılan: ${roundMoney(used)})`
    );
  }

  const material = await Material.findById(mov.materialId);
  if (!material) throw new Error("Hammadde bulunamadı");

  const delta = roundMoney(qty - mov.qty);
  if (material.qtyOnHand + delta < -0.0001) {
    throw new Error(
      `Yetersiz stok: ${material.name} (kalan ${material.qtyOnHand})`
    );
  }

  material.qtyOnHand = roundMoney(material.qtyOnHand + delta);
  if (patch.unitPrice > 0) {
    material.lastPurchasePrice = patch.unitPrice;
  }
  await material.save();

  mov.date = patch.date;
  mov.qty = qty;
  mov.unitPrice = patch.unitPrice;
  mov.code = (patch.code ?? mov.code ?? "").trim();
  if (patch.expiryDate === null) {
    mov.set("expiryDate", null);
  } else if (patch.expiryDate) {
    mov.expiryDate = patch.expiryDate;
  }
  await mov.save();
  return mov;
}

/** Manuel kullanım satırı düzenle — stok miktarını delta ile düzeltir */
export async function updateConsumeMovement(
  id: string,
  patch: { date: Date; qty: number }
) {
  const mov = await StockMovement.findById(id);
  if (!mov || mov.type !== "consume") {
    throw new Error("Kullanım satırı bulunamadı");
  }

  const newAbs = Math.abs(patch.qty);
  if (!(newAbs > 0)) throw new Error("Miktar 0’dan büyük olmalı");
  const oldAbs = Math.abs(mov.qty);

  if (mov.sourceMovementId) {
    const source = await StockMovement.findById(mov.sourceMovementId);
    if (!source || (source.type !== "opening" && source.type !== "purchase")) {
      throw new Error("Kaynak stok satırı bulunamadı");
    }
    const siblings = await StockMovement.find({
      type: "consume",
      sourceMovementId: source._id,
      _id: { $ne: mov._id },
    }).lean();
    const othersUsed = siblings.reduce((s, m) => s + Math.abs(m.qty), 0);
    const remaining = roundMoney(source.qty - othersUsed);
    if (newAbs > remaining + 0.0001) {
      throw new Error(
        `Kalan miktardan fazla olamaz (kalan: ${remaining})`
      );
    }
  }

  const material = await Material.findById(mov.materialId);
  if (!material) throw new Error("Hammadde bulunamadı");

  // Eski çıkış geri, yeni çıkış uygula → qtyOnHand += oldAbs - newAbs
  const delta = roundMoney(oldAbs - newAbs);
  if (material.qtyOnHand + delta < -0.0001) {
    throw new Error(
      `Yetersiz stok: ${material.name} (kalan ${material.qtyOnHand})`
    );
  }
  material.qtyOnHand = roundMoney(material.qtyOnHand + delta);
  await material.save();

  mov.date = patch.date;
  mov.qty = -newAbs;
  const ym = `${patch.date.getUTCFullYear()}-${String(patch.date.getUTCMonth() + 1).padStart(2, "0")}`;
  if ((mov.note || "").includes("Manuel kullanım")) {
    mov.note = `Manuel kullanım (${ym})`;
  }
  await mov.save();
  return mov;
}

/** Kullanım satırını sil — stoku geri yazar */
export async function deleteConsumeMovement(id: string) {
  const mov = await StockMovement.findById(id);
  if (!mov || mov.type !== "consume") {
    throw new Error("Kullanım satırı bulunamadı");
  }

  const material = await Material.findById(mov.materialId);
  if (!material) throw new Error("Hammadde bulunamadı");

  const restore = Math.abs(mov.qty);
  material.qtyOnHand = roundMoney(material.qtyOnHand + restore);
  await material.save();

  const snapshot = mov.toObject();
  await mov.deleteOne();
  return snapshot;
}

export async function unitCostForProduct(productId: string | Types.ObjectId) {
  const recipe = await Recipe.findOne({ productId }).lean();
  if (!recipe?.lines?.length) return 0;

  let total = 0;
  for (const line of recipe.lines) {
    const mat = await Material.findById(line.materialId).lean();
    if (!mat) continue;
    const waste = 1 + (recipe.wastePercent ?? 0) / 100;
    total += line.qty * (mat.lastPurchasePrice ?? 0) * waste;
  }
  return roundMoney(total);
}

export function purchaseTotals(
  lines: { qty: number; unitPriceNet: number; vatRate: number }[]
) {
  let totalNet = 0;
  let totalVat = 0;
  for (const line of lines) {
    const net = line.qty * line.unitPriceNet;
    totalNet += net;
    totalVat += vatAmount(net, line.vatRate);
  }
  return {
    totalNet: roundMoney(totalNet),
    totalVat: roundMoney(totalVat),
    totalGross: roundMoney(totalNet + totalVat),
  };
}
