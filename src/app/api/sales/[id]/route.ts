import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import { Sale } from "@/lib/models/Sale";
import { Payment } from "@/lib/models/Payment";
import { StockMovement } from "@/lib/models/StockMovement";
import { Material } from "@/lib/models/Material";
import { buildSaleLines, rememberPartyPrices } from "@/lib/sales";
import { roundMoney } from "@/lib/vat";
import { formatEur } from "@/lib/utils";
import { logDeletion, logUpdate } from "@/lib/activity-log";
import {
  reallocatePartyReceives,
  settleCustomerExcess,
} from "@/lib/customer-credit";

const lineSchema = z.object({
  productId: z.string().min(1),
  qty: z.number().positive(),
  unitPrice: z.number().min(0).optional(),
});

const updateSchema = z.object({
  partyId: z.string().min(1).optional(),
  date: z.string().min(1).optional(),
  note: z.string().optional(),
  lines: z.array(lineSchema).min(1).optional(),
  invoiced: z.boolean().optional(),
  /** Mevcut tahsilatların yöntemini düzelt (nakit/banka) */
  paymentMethod: z.enum(["cash", "bank"]).optional(),
  paymentDate: z.string().min(1).optional(),
});

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const { id } = await params;
  const parsed = updateSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    await connectDb();
    const sale = await Sale.findById(id);
    if (!sale) {
      return NextResponse.json({ error: "Satış bulunamadı" }, { status: 404 });
    }
    if (sale.isOpening) {
      return NextResponse.json(
        {
          error:
            "Açılış alacağı düzenlenemez — silip yeniden gir veya tahsilat ekle",
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const prevRevenue = roundMoney(sale.totalRevenue ?? 0);
    if (data.partyId) sale.partyId = data.partyId as unknown as typeof sale.partyId;
    if (data.date) sale.date = toUtcNoon(data.date);
    if (data.note !== undefined) sale.note = data.note;
    if (data.invoiced !== undefined) sale.invoiced = data.invoiced;

    if (data.lines || data.invoiced !== undefined) {
      const partyId = String(sale.partyId);
      const inputLines = data.lines
        ? data.lines
        : (sale.lines ?? []).map(
            (l: { productId?: unknown; qty: number; unitPrice: number }) => ({
              productId: String(l.productId),
              qty: l.qty,
              unitPrice: l.unitPrice,
            })
          );
      const built = await buildSaleLines(partyId, inputLines, {
        invoiced: sale.isInternalTransfer
          ? false
          : sale.invoiced !== false,
      });
      if (sale.isInternalTransfer) {
        const over = roundMoney((sale.paidAmount ?? 0) - built.totalGross);
        if (over > 0.0001) {
          sale.paidAmount = built.totalGross;
          await settleCustomerExcess(
            String(sale.partyId),
            over,
            String(sale._id)
          );
        }
        sale.lines = built.lines as typeof sale.lines;
        sale.totalRevenue = built.totalGross;
        sale.totalNet = built.totalNet;
        sale.totalCogs = built.totalCogs;
        sale.transferNet = built.totalNet;
        sale.transferGross = built.totalGross;
        sale.invoiced = false;
      } else {
        const over = roundMoney((sale.paidAmount ?? 0) - built.totalGross);
        if (over > 0.0001) {
          sale.paidAmount = built.totalGross;
          await settleCustomerExcess(
            String(sale.partyId),
            over,
            String(sale._id)
          );
        }
        sale.lines = built.lines as typeof sale.lines;
        sale.totalRevenue = built.totalGross;
        sale.totalNet = built.totalNet;
        sale.totalCogs = built.totalCogs;
        sale.invoiced = built.invoiced;
        sale.transferNet = 0;
        sale.transferGross = 0;
      }
      await rememberPartyPrices(
        partyId,
        built.lines.map((l) => ({
          productId: String(l.productId),
          unitPrice: l.unitPrice,
        }))
      );
    }

    if (data.paymentMethod !== undefined || data.paymentDate !== undefined) {
      const payments = await Payment.find({
        saleId: id,
        direction: "receive",
      }).sort({ date: 1, createdAt: 1 });

      // Avans / başka satıştan düşülen tahsilatta saleId olmayabilir —
      // satır düzenlemesini engelleme, yöntem/tarih varsa güncelle.
      for (const p of payments) {
        if (data.paymentMethod !== undefined) p.method = data.paymentMethod;
        if (data.paymentDate) p.date = toUtcNoon(data.paymentDate);
        await p.save();
      }
    }

    await sale.save();
    const populated = await Sale.findById(sale._id)
      .populate("partyId", "name type")
      .populate("lines.productId", "name unit")
      .lean();
    const nextRevenue = roundMoney(sale.totalRevenue ?? 0);
    const partyName =
      populated?.partyId &&
      typeof populated.partyId === "object" &&
      "name" in populated.partyId
        ? String((populated.partyId as { name?: string }).name ?? "Satış")
        : "Satış";
    await logUpdate({
      entityKind: "sale",
      title: partyName,
      detail:
        Math.abs(prevRevenue - nextRevenue) > 0.009
          ? `${formatEur(prevRevenue)} → ${formatEur(nextRevenue)}`
          : "satış satırı",
      amount: nextRevenue,
      href: "/tepsi",
      entityDate: sale.date,
    });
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
  try {
    await connectDb();
    const sale = await Sale.findById(id).populate("partyId", "name");
    if (!sale) {
      return NextResponse.json({ error: "Satış bulunamadı" }, { status: 404 });
    }

    const party =
      sale.partyId && typeof sale.partyId === "object" && "name" in sale.partyId
        ? String((sale.partyId as { name?: string }).name ?? "—")
        : "—";
    await logDeletion({
      entityKind: "sale",
      title: party,
      detail: sale.isOpening ? "açılış alacağı" : "tepsi satışı",
      amount: sale.totalRevenue ?? 0,
      href: "/tepsi",
      entityDate: sale.date,
    });

    /** Stok düşümü varsa geri al */
    const movs = await StockMovement.find({ saleId: id }).lean();
    for (const m of movs) {
      const mat = await Material.findById(m.materialId);
      if (mat) {
        mat.qtyOnHand = roundMoney((mat.qtyOnHand ?? 0) - (m.qty ?? 0));
        await mat.save();
      }
    }
    if (movs.length) {
      await StockMovement.deleteMany({ saleId: id });
    }

    const partyId = String(
      sale.partyId && typeof sale.partyId === "object" && "_id" in sale.partyId
        ? (sale.partyId as { _id: unknown })._id
        : sale.partyId
    );
    await Payment.deleteMany({ saleId: id });
    await Sale.findByIdAndDelete(id);
    await reallocatePartyReceives(partyId);

    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
