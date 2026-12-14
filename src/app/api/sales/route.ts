import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession, requireWriteSession } from "@/lib/api";
import { Sale } from "@/lib/models/Sale";
import { Payment } from "@/lib/models/Payment";
import { Party } from "@/lib/models/Party";
import { applyStockMovement } from "@/lib/stock";
import { Recipe } from "@/lib/models/Product";
import { buildSaleLines, rememberPartyPrices } from "@/lib/sales";
import { roundMoney } from "@/lib/vat";
import {
  restoreCustomerCredit,
  settleCustomerExcess,
  takeCustomerCredit,
} from "@/lib/customer-credit";
import { openSaleRemainingMatch } from "@/lib/open-sales";

const lineSchema = z.object({
  productId: z.string().min(1),
  qty: z.number().positive(),
  unitPrice: z.number().min(0).optional(),
});

const schema = z.object({
  partyId: z.string().min(1),
  date: z.string().min(1),
  note: z.string().optional(),
  lines: z.array(lineSchema).min(1),
  /** false = faturasız, KDV eklenmez */
  invoiced: z.boolean().optional().default(true),
  consumeStock: z.boolean().optional().default(false),
  paidAmount: z.number().min(0).optional(),
  paymentDate: z.string().min(1).optional(),
  paymentMethod: z.enum(["cash", "bank"]).optional(),
});

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const date = new URL(req.url).searchParams.get("date");
  await connectDb();
  const filter = date
    ? {
        date: {
          $gte: new Date(`${date}T00:00:00.000Z`),
          $lte: new Date(`${date}T23:59:59.999Z`),
        },
      }
    : {};

  const populate = [
    { path: "partyId", select: "name type code owned" },
    { path: "lines.productId", select: "name unit" },
  ];

  // Son 300 + tüm açık borçlar (eski açık satışlar tahsilatta kaybolmasın)
  const [recent, openOnes] = await Promise.all([
    Sale.find(filter)
      .sort({ date: -1 })
      .limit(300)
      .populate(populate)
      .lean(),
    date
      ? Promise.resolve([])
      : Sale.find(openSaleRemainingMatch())
          .sort({ date: -1 })
          .populate(populate)
          .lean(),
  ]);

  const byId = new Map<string, (typeof recent)[number]>();
  for (const s of openOnes) byId.set(String(s._id), s);
  for (const s of recent) byId.set(String(s._id), s);
  const items = Array.from(byId.values()).sort((a, b) => {
    const da = new Date(a.date).getTime();
    const db = new Date(b.date).getTime();
    return db - da;
  });

  const ids = items.map((s) => s._id);
  const payments = await Payment.find({
    saleId: { $in: ids },
    direction: "receive",
  })
    .sort({ date: -1, createdAt: -1 })
    .lean();

  const lastBySale = new Map<string, (typeof payments)[number]>();
  for (const p of payments) {
    const key = String(p.saleId);
    if (!lastBySale.has(key)) lastBySale.set(key, p);
  }

  const enriched = items.map((s) => {
    const last = lastBySale.get(String(s._id));
    return {
      ...s,
      lastPayment: last
        ? {
            date: last.date,
            amount: last.amount,
            method: last.method,
          }
        : null,
    };
  });

  return NextResponse.json(enriched);
}

export async function POST(req: Request) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const data = parsed.data;
  const date = toUtcNoon(data.date);

  try {
    await connectDb();
    const party = await Party.findById(data.partyId).lean();
    if (!party || party.active === false) {
      throw new Error("Cari bulunamadı");
    }
    const isInternal =
      party.type === "store" && party.owned === true;

    const built = await buildSaleLines(data.partyId, data.lines, {
      invoiced: isInternal ? false : data.invoiced,
    });

    if (isInternal) {
      const noteBits = [
        "İç transfer",
        (data.note ?? "").trim(),
      ].filter(Boolean);
      const creditApplied = await takeCustomerCredit(
        data.partyId,
        built.totalGross
      );
      let sale;
      try {
        sale = await Sale.create({
          partyId: data.partyId,
          date,
          lines: built.lines,
          totalRevenue: built.totalGross,
          totalNet: built.totalNet,
          totalCogs: built.totalCogs,
          transferNet: built.totalNet,
          transferGross: built.totalGross,
          invoiced: false,
          isInternalTransfer: true,
          paidAmount: creditApplied,
          note: noteBits.join(" · "),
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

      for (const line of built.lines) {
        const recipe = await Recipe.findOne({ productId: line.productId });
        if (!recipe) continue;
        const waste = 1 + (recipe.wastePercent ?? 0) / 100;
        for (const r of recipe.lines) {
          await applyStockMovement({
            materialId: r.materialId,
            type: "consume",
            qty: -(r.qty * line.qty * waste),
            date,
            partyId: data.partyId,
            saleId: sale._id,
            note: "İç transfer stok",
          });
        }
      }

      const party = await Party.findById(data.partyId).select("saleCredit").lean();
      return NextResponse.json(
        {
          ...sale.toObject(),
          creditApplied,
          appliedToOtherDebts: 0,
          creditAdded: 0,
          saleCredit: roundMoney(party?.saleCredit ?? 0),
        },
        { status: 201 }
      );
    }

    const cash = roundMoney(data.paidAmount ?? 0);
    const creditApplied = await takeCustomerCredit(
      data.partyId,
      built.totalGross
    );
    const room = roundMoney(Math.max(0, built.totalGross - creditApplied));
    const appliedCash = roundMoney(Math.min(cash, room));
    const excess = roundMoney(cash - appliedCash);
    const noteBits = [(data.note ?? "").trim()];
    if (creditApplied > 0.0001) {
      noteBits.push(`avans ${creditApplied.toFixed(2)} EUR düşüldü`);
    }

    let sale;
    try {
      sale = await Sale.create({
        partyId: data.partyId,
        date,
        lines: built.lines,
        totalRevenue: built.totalGross,
        totalNet: built.totalNet,
        totalCogs: built.totalCogs,
        invoiced: built.invoiced,
        isInternalTransfer: false,
        transferNet: 0,
        transferGross: 0,
        paidAmount: roundMoney(creditApplied + appliedCash),
        note: noteBits.filter(Boolean).join(" · "),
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

    if (cash > 0) {
      await Payment.create({
        partyId: data.partyId,
        direction: "receive",
        amount: cash,
        method: data.paymentMethod ?? "cash",
        date: data.paymentDate ? toUtcNoon(data.paymentDate) : date,
        saleId: sale._id,
        note:
          excess > 0.0001
            ? `Satış tahsilatı · fazla ${excess.toFixed(2)} EUR`
            : "Satış tahsilatı",
      });
    }

    const settled =
      excess > 0.0001
        ? await settleCustomerExcess(data.partyId, excess, String(sale._id))
        : { appliedToDebts: 0, creditAdded: 0, saleCredit: 0 };

    if (data.consumeStock) {
      for (const line of built.lines) {
        const recipe = await Recipe.findOne({ productId: line.productId });
        if (!recipe) continue;
        const waste = 1 + (recipe.wastePercent ?? 0) / 100;
        for (const r of recipe.lines) {
          await applyStockMovement({
            materialId: r.materialId,
            type: "consume",
            qty: -(r.qty * line.qty * waste),
            date,
            partyId: data.partyId,
            saleId: sale._id,
            note: "Satış stok tüketimi",
          });
        }
      }
    }

    return NextResponse.json(
      {
        ...sale.toObject(),
        creditApplied,
        appliedToOtherDebts: settled.appliedToDebts,
        creditAdded: settled.creditAdded,
        saleCredit: settled.saleCredit,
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
