import { NextResponse } from "next/server";
import { z } from "zod";
import { Types } from "mongoose";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import { Purchase } from "@/lib/models/Purchase";
import { Material } from "@/lib/models/Material";
import { StockMovement } from "@/lib/models/StockMovement";
import { Payment } from "@/lib/models/Payment";
import { Party } from "@/lib/models/Party";
import {
  applyStockMovement,
  purchaseTotals,
  updateOpeningMovement,
} from "@/lib/stock";
import { roundMoney } from "@/lib/vat";
import { formatEur } from "@/lib/utils";
import { logDeletion, logUpdate } from "@/lib/activity-log";

const lineSchema = z.object({
  materialId: z.string().min(1),
  qty: z.number().positive(),
  unitPriceNet: z.number().min(0),
  vatRate: z.union([z.literal(0), z.literal(0.13), z.literal(0.24)]),
  expiryDate: z.string().optional().nullable(),
});

const patchSchema = z.object({
  partyId: z.string().min(1).optional(),
  date: z.string().min(1).optional(),
  invoiceNo: z.string().optional(),
  note: z.string().optional(),
  lines: z.array(lineSchema).min(1).optional(),
  paymentMethod: z.enum(["cash", "bank"]).optional(),
  paidCash: z.number().min(0).optional(),
  paidBank: z.number().min(0).optional(),
});

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

async function reversePurchaseStock(purchaseId: string) {
  const movs = await StockMovement.find({
    purchaseId,
    type: "purchase",
  });
  if (!movs.length) return;

  for (const mov of movs) {
    const used = await StockMovement.countDocuments({
      type: "consume",
      sourceMovementId: mov._id,
    });
    if (used > 0) {
      throw new Error(
        "Bu alımdan stok kullanılmış — önce tüketimleri geri al, sonra sil/düzenle"
      );
    }
  }

  for (const mov of movs) {
    const mat = await Material.findById(mov.materialId);
    if (mat) {
      mat.qtyOnHand = roundMoney((mat.qtyOnHand ?? 0) - (mov.qty ?? 0));
      if (mat.qtyOnHand < -0.0001) {
        throw new Error(
          `Yetersiz stok geri alma: ${mat.name} (kalan ${mat.qtyOnHand + (mov.qty ?? 0)})`
        );
      }
      await mat.save();
    }
  }
  await StockMovement.deleteMany({ purchaseId, type: "purchase" });
}

async function recreatePurchaseStock(opts: {
  purchaseId: Types.ObjectId | string;
  partyId: Types.ObjectId | string;
  partyName: string;
  invoiceNo: string;
  date: Date;
  lines: {
    materialId: string;
    qty: number;
    unitPriceNet: number;
    vatRate: number;
    expiryDate?: Date;
  }[];
}) {
  for (const line of opts.lines) {
    const mat = await Material.findById(line.materialId).lean();
    const invoice = opts.invoiceNo.trim();
    const noteParts = [
      `Alım · ${opts.partyName}`,
      invoice ? `Fatura ${invoice}` : null,
    ].filter(Boolean);

    await applyStockMovement({
      materialId: line.materialId,
      type: "purchase",
      qty: line.qty,
      unitPrice: line.unitPriceNet,
      vatRate: line.vatRate,
      date: opts.date,
      code: mat?.code ?? "",
      expiryDate: line.expiryDate,
      partyId: opts.partyId,
      purchaseId: opts.purchaseId,
      note: noteParts.join(" · "),
    });
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const { id } = await params;
  if (!Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Geçersiz id" }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    await connectDb();
    const purchase = await Purchase.findById(id);
    if (!purchase) {
      return NextResponse.json({ error: "Alım bulunamadı" }, { status: 404 });
    }
    if (purchase.isOpening) {
      return NextResponse.json(
        { error: "Açılış borcu Alımlar’dan düzenlenmez — Borçlar sekmesini kullan" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const prevGross = roundMoney(purchase.totalGross ?? 0);
    const partyId = data.partyId ?? String(purchase.partyId);
    const party = await Party.findById(partyId).lean();
    if (!party) throw new Error("Tedarikçi bulunamadı");

    if (data.partyId) purchase.partyId = data.partyId as unknown as typeof purchase.partyId;
    if (data.date) purchase.date = toUtcNoon(data.date);
    if (data.invoiceNo !== undefined) purchase.invoiceNo = data.invoiceNo.trim();
    if (data.note !== undefined) purchase.note = data.note.trim();

    if (data.lines?.length) {
      const lines = data.lines.map((line) => ({
        materialId: line.materialId,
        qty: line.qty,
        unitPriceNet: line.unitPriceNet,
        vatRate: line.vatRate,
        expiryDate: line.expiryDate?.trim()
          ? toUtcNoon(line.expiryDate.trim())
          : undefined,
      }));
      const totals = purchaseTotals(lines);
      if ((purchase.paidAmount ?? 0) > totals.totalGross + 0.0001) {
        throw new Error(
          `Ödenen (${roundMoney(purchase.paidAmount ?? 0)} EUR) yeni faturadan büyük olamaz (${totals.totalGross} EUR)`
        );
      }

      const existingMovs = await StockMovement.find({
        purchaseId: id,
        type: "purchase",
      }).sort({ createdAt: 1 });

      const sameSingle =
        existingMovs.length === 1 &&
        lines.length === 1 &&
        String(existingMovs[0].materialId) === String(lines[0].materialId);

      if (sameSingle) {
        await updateOpeningMovement(String(existingMovs[0]._id), {
          date: purchase.date,
          qty: lines[0].qty,
          unitPrice: lines[0].unitPriceNet,
          expiryDate: lines[0].expiryDate ?? null,
        });
        existingMovs[0].vatRate = lines[0].vatRate;
        existingMovs[0].partyId = purchase.partyId;
        const invoice = (purchase.invoiceNo || "").trim();
        existingMovs[0].note = [
          `Alım · ${party.name}`,
          invoice ? `Fatura ${invoice}` : null,
        ]
          .filter(Boolean)
          .join(" · ");
        await existingMovs[0].save();
      } else {
        await reversePurchaseStock(id);
        await recreatePurchaseStock({
          purchaseId: id,
          partyId: purchase.partyId,
          partyName: party.name,
          invoiceNo: purchase.invoiceNo || "",
          date: purchase.date,
          lines: lines.map((l) => ({
            materialId: String(l.materialId),
            qty: l.qty,
            unitPriceNet: l.unitPriceNet,
            vatRate: l.vatRate,
            expiryDate: l.expiryDate,
          })),
        });
      }

      purchase.lines = lines as typeof purchase.lines;
      purchase.totalNet = totals.totalNet;
      purchase.totalVat = totals.totalVat;
      purchase.totalGross = totals.totalGross;
    } else if (data.date || data.partyId || data.invoiceNo !== undefined) {
      /** Satır yoksa sadece stok hareketi meta güncelle */
      const movs = await StockMovement.find({
        purchaseId: id,
        type: "purchase",
      });
      for (const mov of movs) {
        if (data.date) mov.date = purchase.date;
        mov.partyId = purchase.partyId;
        const invoice = (purchase.invoiceNo || "").trim();
        mov.note = [
          `Alım · ${party.name}`,
          invoice ? `Fatura ${invoice}` : null,
        ]
          .filter(Boolean)
          .join(" · ");
        await mov.save();
      }
    }

    if (data.paidCash !== undefined || data.paidBank !== undefined) {
      const cash = roundMoney(Math.max(0, data.paidCash ?? 0));
      const bank = roundMoney(Math.max(0, data.paidBank ?? 0));
      const paid = roundMoney(cash + bank);
      if (paid > roundMoney(purchase.totalGross ?? 0) + 0.0001) {
        throw new Error(
          `Ödeme (${paid} EUR) faturadan büyük olamaz (${roundMoney(purchase.totalGross ?? 0)} EUR)`
        );
      }
      const existing = await Payment.find({
        purchaseId: id,
        direction: "pay",
      }).sort({ date: 1, createdAt: 1 });
      const payDate = existing[0]?.date ?? purchase.date;
      await Payment.deleteMany({ purchaseId: id, direction: "pay" });
      if (cash > 0.0001) {
        await Payment.create({
          partyId: purchase.partyId,
          direction: "pay",
          amount: cash,
          method: "cash",
          date: payDate,
          purchaseId: purchase._id,
          note: "Alım ödemesi",
        });
      }
      if (bank > 0.0001) {
        await Payment.create({
          partyId: purchase.partyId,
          direction: "pay",
          amount: bank,
          method: "bank",
          date: payDate,
          purchaseId: purchase._id,
          note: "Alım ödemesi",
        });
      }
      purchase.paidAmount = paid;
    } else if (data.paymentMethod) {
      const payments = await Payment.find({
        purchaseId: id,
        direction: "pay",
      });
      for (const p of payments) {
        p.method = data.paymentMethod;
        if (data.partyId) p.partyId = purchase.partyId;
        await p.save();
      }
    } else if (data.partyId) {
      await Payment.updateMany(
        { purchaseId: id, direction: "pay" },
        { $set: { partyId: purchase.partyId } }
      );
    }

    await purchase.save();
    const nextGross = roundMoney(purchase.totalGross ?? 0);
    await logUpdate({
      entityKind: "purchase",
      title: party.name || "Alım",
      detail:
        Math.abs(prevGross - nextGross) > 0.009
          ? `${formatEur(prevGross)} → ${formatEur(nextGross)}`
          : "alım satırı",
      amount: nextGross,
      href: "/alimlar",
      entityDate: purchase.date,
    });
    const populated = await Purchase.findById(purchase._id)
      .populate("partyId", "name")
      .populate("lines.materialId", "name unit code")
      .lean();
    return NextResponse.json(populated);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const { id } = await params;
  if (!Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Geçersiz id" }, { status: 400 });
  }

  try {
    await connectDb();
    const purchase = await Purchase.findById(id).populate("partyId", "name");
    if (!purchase) {
      return NextResponse.json({ error: "Alım bulunamadı" }, { status: 404 });
    }
    if (purchase.isOpening) {
      return NextResponse.json(
        { error: "Açılış borcu Alımlar’dan silinmez — Borçlar sekmesini kullan" },
        { status: 400 }
      );
    }

    const party =
      purchase.partyId &&
      typeof purchase.partyId === "object" &&
      "name" in purchase.partyId
        ? String((purchase.partyId as { name?: string }).name ?? "—")
        : "—";
    await logDeletion({
      entityKind: "purchase",
      title: party,
      detail: purchase.invoiceNo
        ? `fatura ${purchase.invoiceNo}`
        : "alım faturası",
      amount: purchase.totalGross ?? 0,
      href: "/alimlar",
      entityDate: purchase.date,
    });

    await reversePurchaseStock(id);
    await Payment.deleteMany({ purchaseId: id });
    await Purchase.findByIdAndDelete(id);

    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
