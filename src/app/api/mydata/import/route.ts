import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import { Sale } from "@/lib/models/Sale";
import { Party } from "@/lib/models/Party";
import { buildSaleLines, rememberPartyPrices } from "@/lib/sales";
import { takeCustomerCredit, restoreCustomerCredit } from "@/lib/customer-credit";
import { roundMoney } from "@/lib/vat";
import {
  fetchLastTransmittedInvoice,
  fetchTransmittedByMark,
} from "@/lib/mydata/client";
import { upsertProductMaps } from "@/lib/mydata/resolve";
import "@/lib/models/register";

const lineMapSchema = z.object({
  itemCode: z.string().min(1),
  productId: z.string().min(1),
  description: z.string().optional(),
});

const schema = z.object({
  /** Aktarılacak fatura MARK — zorunlu tercih */
  mark: z.string().min(1),
  /** issueDate yyyy-MM-dd — MARK aramasını hızlandırır */
  issueDate: z.string().optional(),
  partyId: z.string().min(1),
  /** itemCode → productId; eksik satırlar için zorunlu */
  productMaps: z.array(lineMapSchema).default([]),
  /** AFM yoksa / yanlışsa carinin code alanına yaz */
  savePartyAfm: z.boolean().optional().default(true),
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
      (await fetchTransmittedByMark(data.mark, data.issueDate)) ||
      (await fetchLastTransmittedInvoice(7));
    if (!invoice || invoice.mark !== data.mark) {
      return NextResponse.json(
        { error: "Fatura bulunamadı (MARK eşleşmedi). Listeyi yenileyin." },
        { status: 404 }
      );
    }

    const dup = await Sale.findOne({ mydataMark: invoice.mark })
      .select("_id")
      .lean();
    if (dup) {
      return NextResponse.json(
        { error: "Bu fatura zaten aktarılmış", saleId: String(dup._id) },
        { status: 409 }
      );
    }

    const party = await Party.findById(data.partyId);
    if (!party || party.active === false) {
      return NextResponse.json({ error: "Cari bulunamadı" }, { status: 404 });
    }

    if (
      data.savePartyAfm &&
      invoice.counterpartVat &&
      !(party.code || "").trim()
    ) {
      party.code = invoice.counterpartVat.trim();
      await party.save();
    }

    await upsertProductMaps(
      data.productMaps.map((m) => ({
        itemCode: m.itemCode,
        productId: m.productId,
        description: m.description,
      }))
    );

    const mapByCode = new Map(
      data.productMaps.map((m) => [m.itemCode.trim(), m.productId])
    );
    // DB'deki eski map'leri de kullan
    const { MydataProductMap } = await import("@/lib/models/MydataProductMap");
    const codes = invoice.lines.map((l) => l.code.trim()).filter(Boolean);
    const existingMaps = await MydataProductMap.find({
      itemCode: { $in: codes },
    }).lean();
    for (const m of existingMaps) {
      if (!mapByCode.has(m.itemCode)) {
        mapByCode.set(m.itemCode, String(m.productId));
      }
    }

    const inputLines: { productId: string; qty: number; unitPrice: number }[] =
      [];
    for (const line of invoice.lines) {
      const productId = mapByCode.get(line.code.trim());
      if (!productId) {
        return NextResponse.json(
          {
            error: `Ürün eşlenmedi: ${line.code || "?"} · ${line.description}`,
          },
          { status: 400 }
        );
      }
      if (!(line.qty > 0)) continue;
      inputLines.push({
        productId,
        qty: line.qty,
        unitPrice: roundMoney(line.unitPrice),
      });
    }
    if (!inputLines.length) {
      return NextResponse.json({ error: "Satır yok" }, { status: 400 });
    }

    const built = await buildSaleLines(data.partyId, inputLines, {
      invoiced: true,
    });

    const creditApplied = await takeCustomerCredit(
      data.partyId,
      built.totalGross
    );
    const note = [
      `${invoice.series} ${invoice.aa}`.trim(),
      invoice.counterpartName,
      `MARK ${invoice.mark}`,
    ]
      .filter(Boolean)
      .join(" · ");

    let sale;
    try {
      sale = await Sale.create({
        partyId: data.partyId,
        date: toUtcNoon(invoice.issueDate),
        lines: built.lines,
        totalRevenue: built.totalGross,
        totalNet: built.totalNet,
        totalCogs: built.totalCogs,
        invoiced: true,
        paidAmount: roundMoney(creditApplied),
        note:
          creditApplied > 0.0001
            ? `${note} · avans ${creditApplied.toFixed(2)} EUR düşüldü`
            : note,
        mydataMark: invoice.mark,
        mydataUid: invoice.uid,
      });
    } catch (err) {
      await restoreCustomerCredit(data.partyId, creditApplied);
      throw err;
    }

    await rememberPartyPrices(
      data.partyId,
      built.lines.map((l) => ({
        productId: String(l.productId),
        unitPrice: l.unitPrice,
      }))
    );

    const populated = await Sale.findById(sale._id)
      .populate("partyId", "name type code")
      .populate("lines.productId", "name unit")
      .lean();

    return NextResponse.json(
      {
        sale: populated,
        invoice: {
          mark: invoice.mark,
          series: invoice.series,
          aa: invoice.aa,
          totalGross: invoice.totalGross,
        },
        creditApplied,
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
