import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import { Purchase } from "@/lib/models/Purchase";
import { Expense, Payment } from "@/lib/models/Payment";
import { Party, isDebtPartyType } from "@/lib/models/Party";
import { roundMoney } from "@/lib/vat";

const schema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("supplier"),
    partyId: z.string().min(1),
    date: z.string().min(1),
    amount: z.number().positive(),
    note: z.string().optional(),
    invoiceNo: z.string().optional(),
    paidAmount: z.number().min(0).optional(),
    paymentDate: z.string().min(1).optional(),
    paymentMethod: z.enum(["cash", "bank"]).optional(),
  }),
  z.object({
    kind: z.literal("staff"),
    partyId: z.string().min(1),
    date: z.string().min(1),
    amount: z.number().positive(),
    note: z.string().optional(),
    paidAmount: z.number().min(0).optional(),
    paymentDate: z.string().min(1).optional(),
    paymentMethod: z.enum(["cash", "bank"]).optional(),
  }),
  z.object({
    kind: z.literal("expense"),
    date: z.string().min(1),
    amount: z.number().positive(),
    category: z.string().trim().min(1).max(80).optional(),
    note: z.string().optional(),
    paidAmount: z.number().min(0).optional(),
    paymentDate: z.string().min(1).optional(),
    paymentMethod: z.enum(["cash", "bank"]).optional(),
  }),
]);

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

/** Mevcut açık borç girişi — stok / kar-zarara yazılmaz */
export async function POST(req: Request) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const data = parsed.data;
  const amount = roundMoney(data.amount);
  const paid = roundMoney(data.paidAmount ?? 0);
  if (paid > amount + 0.0001) {
    return NextResponse.json(
      { error: "Ödeme tutarı borçtan büyük olamaz" },
      { status: 400 }
    );
  }

  try {
    await connectDb();
    const date = toUtcNoon(data.date);

    if (data.kind === "supplier") {
      const party = await Party.findById(data.partyId).lean();
      if (!party || party.active === false) {
        return NextResponse.json({ error: "Cari bulunamadı" }, { status: 404 });
      }
      if (!isDebtPartyType(party.type)) {
        return NextResponse.json(
          { error: "Tedarikçi veya şahıs cari seç" },
          { status: 400 }
        );
      }

      const note =
        (data.note || "").trim() || "Açılış borcu (sisteme giriş)";
      const purchase = await Purchase.create({
        partyId: data.partyId,
        date,
        invoiceNo: (data.invoiceNo || "").trim() || "AÇILIŞ",
        lines: [],
        totalNet: amount,
        totalVat: 0,
        totalGross: amount,
        paidAmount: paid,
        isOpening: true,
        note,
      });

      if (paid > 0) {
        await Payment.create({
          partyId: data.partyId,
          direction: "pay",
          amount: paid,
          method: data.paymentMethod ?? "cash",
          date: data.paymentDate ? toUtcNoon(data.paymentDate) : date,
          purchaseId: purchase._id,
          note: "Açılış borcu ödemesi",
        });
      }

      return NextResponse.json(purchase, { status: 201 });
    }

    if (data.kind === "staff") {
      const party = await Party.findById(data.partyId).lean();
      if (!party || party.active === false) {
        return NextResponse.json({ error: "Cari bulunamadı" }, { status: 404 });
      }
      if (party.type !== "staff") {
        return NextResponse.json(
          { error: "Personel cari seç (type=staff)" },
          { status: 400 }
        );
      }

      const description =
        (data.note || "").trim() ||
        `Açılış personel borcu · ${party.name}`;

      const expense = await Expense.create({
        kind: "isletme",
        category: "maaş",
        description,
        amountNet: amount,
        vatRate: 0,
        date,
        method: data.paymentMethod ?? "cash",
        partyId: data.partyId,
        paidAmount: paid,
        isOpening: true,
        recurringKey: "",
      });

      if (paid > 0) {
        await Payment.create({
          partyId: data.partyId,
          direction: "pay",
          amount: paid,
          method: data.paymentMethod ?? "cash",
          date: data.paymentDate ? toUtcNoon(data.paymentDate) : date,
          expenseId: expense._id,
          note: `Açılış personel borcu · ${party.name}`,
        });
      }

      return NextResponse.json(expense, { status: 201 });
    }

    const category = (data.category || "diğer").trim() || "diğer";
    const description =
      (data.note || "").trim() || "Açılış gider borcu (sisteme giriş)";

    const expense = await Expense.create({
      kind: "isletme",
      category,
      description,
      amountNet: amount,
      vatRate: 0,
      date,
      method: data.paymentMethod ?? "bank",
      paidAmount: paid,
      isOpening: true,
      recurringKey: "",
    });

    if (paid > 0) {
      await Payment.create({
        direction: "pay",
        amount: paid,
        method: data.paymentMethod ?? "cash",
        date: data.paymentDate ? toUtcNoon(data.paymentDate) : date,
        expenseId: expense._id,
        note: `Açılış gider borcu · ${category}`,
      });
    }

    return NextResponse.json(expense, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
