import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Product } from "@/lib/models/Product";
import { Sale, PriceList } from "@/lib/models/Sale";
import { applyStockMovement, unitCostForProduct } from "@/lib/stock";
import { Recipe } from "@/lib/models/Product";
import { roundMoney } from "@/lib/vat";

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
  consumeStock: z.boolean().optional().default(true),
});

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

  const items = await Sale.find(filter)
    .sort({ date: -1 })
    .limit(100)
    .populate("partyId", "name type")
    .lean();
  return NextResponse.json(items);
}

export async function POST(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const data = parsed.data;
  const date = new Date(data.date);

  try {
    await connectDb();
    const lines = [];
    let totalRevenue = 0;
    let totalCogs = 0;

    for (const line of data.lines) {
      const product = await Product.findById(line.productId);
      if (!product) throw new Error("Ürün bulunamadı");

      const priceRow = await PriceList.findOne({
        partyId: data.partyId,
        productId: line.productId,
      }).lean();

      const unitPrice =
        line.unitPrice ??
        priceRow?.unitPrice ??
        product.defaultSalePrice ??
        0;

      const unitCost = await unitCostForProduct(line.productId);
      lines.push({
        productId: line.productId,
        qty: line.qty,
        unitPrice,
        unitCost,
      });
      totalRevenue += line.qty * unitPrice;
      totalCogs += line.qty * unitCost;
    }

    const sale = await Sale.create({
      partyId: data.partyId,
      date,
      lines,
      totalRevenue: roundMoney(totalRevenue),
      totalCogs: roundMoney(totalCogs),
      note: data.note ?? "",
    });

    if (data.consumeStock) {
      for (const line of lines) {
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
            note: "Tepsi sevkiyat tüketimi",
          });
        }
      }
    }

    return NextResponse.json(sale, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
