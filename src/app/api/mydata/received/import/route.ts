import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import { Purchase } from "@/lib/models/Purchase";
import { Party } from "@/lib/models/Party";
import { Material } from "@/lib/models/Material";
import { Payment } from "@/lib/models/Payment";
import { applyStockMovement, purchaseTotals } from "@/lib/stock";
import { roundMoney } from "@/lib/vat";
import {
  restoreSupplierCredit,
  settleSupplierExcess,
  takeSupplierCredit,
} from "@/lib/supplier-credit";
import {
  fetchLastReceivedInvoice,
  fetchReceivedByMark,
} from "@/lib/mydata/client";
import {
  clampPurchaseVat,
  upsertMaterialMaps,
} from "@/lib/mydata/resolve-purchase";
import { MydataMaterialMap } from "@/lib/models/MydataMaterialMap";
import "@/lib/models/register";

const lineMapSchema = z.object({
  itemCode: z.string().min(1),
  materialId: z.string().min(1),
  description: z.string().optional(),
});

const schema = z.object({
  mark: z.string().min(1),
  issueDate: z.string().optional(),
  partyId: z.string().min(1),
  materialMaps: z.array(lineMapSchema).default([]),
  savePartyAfm: z.boolean().optional().default(true),
  paidAmount: z.number().min(0).optional(),
  paymentMethod: z.enum(["cash", "bank"]).optional(),
});

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

export async function POST(req: Request) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const data = parsed.data;

  try {
    await connectDb();

    const invoice =
      (await fetchReceivedByMark(data.mark, data.issueDate)) ||
      (await fetchLastReceivedInvoice(14));
    if (!invoice || invoice.mark !== data.mark) {
      return NextResponse.json(
        { error: "Fatura bulunamadı (MARK eşleşmedi). Listeyi yenileyin." },
        { status: 404 }
      );
    }

    const dup = await Purchase.findOne({ mydataMark: invoice.mark })
      .select("_id")
      .lean();
    if (dup) {
      return NextResponse.json(
        {
          error: "Bu fatura zaten aktarılmış",
          purchaseId: String(dup._id),
        },
        { status: 409 }
      );
    }

    const party = await Party.findById(data.partyId);
    if (!party || party.active === false || party.type !== "supplier") {
      return NextResponse.json(
        { error: "Tedarikçi bulunamadı" },
        { status: 404 }
      );
    }

    if (
      data.savePartyAfm &&
      invoice.issuerVat &&
      !(party.code || "").trim()
    ) {
      party.code = invoice.issuerVat.trim();
      await party.save();
    }

    await upsertMaterialMaps(
      data.materialMaps.map((m) => ({
        itemCode: m.itemCode,
        materialId: m.materialId,
        description: m.description,
      }))
    );

    const mapByCode = new Map(
      data.materialMaps.map((m) => [m.itemCode.trim(), m.materialId])
    );
    const codes = invoice.lines.map((l) => l.code.trim()).filter(Boolean);
    const existingMaps = await MydataMaterialMap.find({
      itemCode: { $in: codes },
    }).lean();
    for (const m of existingMaps) {
      if (!mapByCode.has(m.itemCode)) {
        mapByCode.set(m.itemCode, String(m.materialId));
      }
    }

    const inputLines: {
      materialId: string;
      qty: number;
      unitPriceNet: number;
      vatRate: 0 | 0.13 | 0.24;
    }[] = [];

    for (const line of invoice.lines) {
      const materialId = mapByCode.get(line.code.trim());
      if (!materialId) {
        return NextResponse.json(
          {
            error: `Malzeme eşlenmedi: ${line.code || "?"} · ${line.description}`,
          },
          { status: 400 }
        );
      }
      if (!(line.qty > 0)) continue;
      inputLines.push({
        materialId,
        qty: line.qty,
        unitPriceNet: roundMoney(line.unitPrice),
        vatRate: clampPurchaseVat(line.vatRate),
      });
    }
    if (!inputLines.length) {
      return NextResponse.json({ error: "Satır yok" }, { status: 400 });
    }

    const totals = purchaseTotals(inputLines);
    const date = toUtcNoon(invoice.issueDate);
    const invoiceNo = `${invoice.series} ${invoice.aa}`.trim();

    const cash = roundMoney(data.paidAmount ?? 0);
    const creditApplied = await takeSupplierCredit(
      data.partyId,
      totals.totalGross
    );
    const room = roundMoney(Math.max(0, totals.totalGross - creditApplied));
    const appliedCash = roundMoney(Math.min(cash, room));
    const excess = roundMoney(cash - appliedCash);
    const noteBits = [
      `myDATA · ${invoice.issuerName || ""}`.trim(),
      `MARK ${invoice.mark}`,
    ];
    if (creditApplied > 0.0001) {
      noteBits.push(`avans ${creditApplied.toFixed(2)} EUR düşüldü`);
    }

    let purchase;
    try {
      purchase = await Purchase.create({
        partyId: data.partyId,
        date,
        invoiceNo,
        note: noteBits.filter(Boolean).join(" · "),
        lines: inputLines,
        ...totals,
        paidAmount: roundMoney(creditApplied + appliedCash),
        mydataMark: invoice.mark,
        mydataUid: invoice.uid,
      });
    } catch (err) {
      await restoreSupplierCredit(data.partyId, creditApplied);
      throw err;
    }

    for (const line of inputLines) {
      const mat = await Material.findById(line.materialId).lean();
      await applyStockMovement({
        materialId: line.materialId,
        type: "purchase",
        qty: line.qty,
        unitPrice: line.unitPriceNet,
        vatRate: line.vatRate,
        date,
        code: mat?.code ?? "",
        partyId: data.partyId,
        purchaseId: purchase._id,
        note: [`Alım · ${party.name}`, `Fatura ${invoiceNo}`]
          .filter(Boolean)
          .join(" · "),
      });
    }

    if (cash > 0) {
      await Payment.create({
        partyId: data.partyId,
        direction: "pay",
        amount: cash,
        method: data.paymentMethod ?? "cash",
        date,
        purchaseId: purchase._id,
        note:
          excess > 0.0001
            ? `Alım ödemesi · fazla ${excess.toFixed(2)} EUR`
            : "Alım ödemesi",
      });
    }

    const settled =
      excess > 0.0001
        ? await settleSupplierExcess(data.partyId, excess, String(purchase._id))
        : { appliedToDebts: 0, creditAdded: 0, purchaseCredit: 0 };

    const populated = await Purchase.findById(purchase._id)
      .populate("partyId", "name type code")
      .populate("lines.materialId", "name unit code")
      .lean();

    return NextResponse.json(
      {
        purchase: populated,
        invoice: {
          mark: invoice.mark,
          series: invoice.series,
          aa: invoice.aa,
          totalGross: invoice.totalGross,
        },
        creditApplied,
        creditAdded: settled.creditAdded,
      },
      { status: 201 }
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
