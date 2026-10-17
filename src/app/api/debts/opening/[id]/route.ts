import { NextResponse } from "next/server";
import { z } from "zod";
import { Types } from "mongoose";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import { Purchase } from "@/lib/models/Purchase";
import { Expense, Payment } from "@/lib/models/Payment";
import { Party, isDebtPartyType } from "@/lib/models/Party";
import { roundMoney } from "@/lib/vat";
import { logDeletion, logUpdate } from "@/lib/activity-log";
import { formatEur } from "@/lib/utils";

const schema = z.object({
  source: z.enum(["purchase", "expense"]),
  partyId: z.string().min(1).optional(),
  date: z.string().min(1).optional(),
  amount: z.number().positive().optional(),
  note: z.string().optional(),
  category: z.string().trim().min(1).max(80).optional(),
  invoiceNo: z.string().optional(),
  paidAmount: z.number().min(0).optional(),
  paymentMethod: z.enum(["cash", "bank"]).optional(),
  paidCash: z.number().min(0).optional(),
  paidBank: z.number().min(0).optional(),
  paymentDate: z.string().min(1).optional(),
});

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

/** Nakit + banka ödemelerini ayrı kayıt olarak yazar */
async function syncSplitPayPayments(opts: {
  filter: { purchaseId?: string; expenseId?: string };
  partyId?: unknown;
  total: number;
  paidCash: number;
  paidBank: number;
  paymentDate?: Date;
  note: string;
}) {
  const cash = roundMoney(Math.max(0, opts.paidCash));
  const bank = roundMoney(Math.max(0, opts.paidBank));
  const paid = roundMoney(cash + bank);
  if (paid > opts.total + 0.0001) {
    throw new Error("Ödeme tutarı borçtan büyük olamaz");
  }

  const existing = await Payment.find({
    ...opts.filter,
    direction: "pay",
  }).sort({ date: 1, createdAt: 1 });
  const payDate = opts.paymentDate ?? existing[0]?.date ?? new Date();

  await Payment.deleteMany({ ...opts.filter, direction: "pay" });

  if (cash > 0.0001) {
    await Payment.create({
      partyId: opts.partyId,
      direction: "pay",
      amount: cash,
      method: "cash",
      date: payDate,
      ...opts.filter,
      note: opts.note,
    });
  }
  if (bank > 0.0001) {
    await Payment.create({
      partyId: opts.partyId,
      direction: "pay",
      amount: bank,
      method: "bank",
      date: payDate,
      ...opts.filter,
      note: opts.note,
    });
  }
  return paid;
}

function resolveSplit(data: z.infer<typeof schema>, _currentPaid: number) {
  if (data.paidCash !== undefined || data.paidBank !== undefined) {
    return {
      paidCash: data.paidCash ?? 0,
      paidBank: data.paidBank ?? 0,
    };
  }
  if (data.paidAmount !== undefined) {
    const paid = data.paidAmount;
    if (paid <= 0) return { paidCash: 0, paidBank: 0 };
    if (data.paymentMethod === "bank") return { paidCash: 0, paidBank: paid };
    return { paidCash: paid, paidBank: 0 };
  }
  return null;
}

/** Açılış borcu düzenle (tedarikçi veya gider) */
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

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    await connectDb();
    const data = parsed.data;
    const touchPayment =
      data.paidAmount !== undefined ||
      data.paymentMethod !== undefined ||
      data.paidCash !== undefined ||
      data.paidBank !== undefined ||
      data.paymentDate !== undefined;

    if (data.source === "purchase") {
      const purchase = await Purchase.findById(id);
      if (!purchase || !purchase.isOpening) {
        return NextResponse.json(
          { error: "Açılış tedarikçi borcu bulunamadı" },
          { status: 404 }
        );
      }

      if (data.partyId) {
        const party = await Party.findById(data.partyId).lean();
        if (!party || party.active === false || !isDebtPartyType(party.type)) {
          return NextResponse.json(
            { error: "Tedarikçi veya şahıs cari seç" },
            { status: 400 }
          );
        }
        purchase.partyId = data.partyId as unknown as typeof purchase.partyId;
      }
      if (data.date) purchase.date = toUtcNoon(data.date);
      if (data.note !== undefined) {
        purchase.note = data.note.trim() || "Açılış borcu (sisteme giriş)";
      }
      if (data.invoiceNo !== undefined) {
        purchase.invoiceNo = data.invoiceNo.trim() || "AÇILIŞ";
      }

      const prevGross = roundMoney(purchase.totalGross ?? 0);
      const splitPreview = resolveSplit(data, purchase.paidAmount ?? 0);
      const paidCheck = splitPreview
        ? roundMoney(splitPreview.paidCash + splitPreview.paidBank)
        : roundMoney(purchase.paidAmount ?? 0);

      if (data.amount !== undefined) {
        const amount = roundMoney(data.amount);
        if (paidCheck > amount + 0.0001) {
          return NextResponse.json(
            { error: `Ödeme (${paidCheck} EUR) yeni tutardan büyük olamaz` },
            { status: 400 }
          );
        }
        purchase.totalGross = amount;
        purchase.totalNet = amount;
        purchase.totalVat = 0;
        purchase.lines = [];
      }

      if (touchPayment) {
        const split =
          splitPreview ??
          ({ paidCash: purchase.paidAmount ?? 0, paidBank: 0 } as const);
        purchase.paidAmount = await syncSplitPayPayments({
          filter: { purchaseId: id },
          partyId: purchase.partyId,
          total: roundMoney(purchase.totalGross ?? 0),
          paidCash: split.paidCash,
          paidBank: split.paidBank,
          paymentDate: data.paymentDate
            ? toUtcNoon(data.paymentDate)
            : undefined,
          note: "Açılış borcu ödemesi",
        });
      }

      await purchase.save();
      const nextGross = roundMoney(purchase.totalGross ?? 0);
      if (nextGross !== prevGross) {
        const party = await Party.findById(purchase.partyId)
          .select("name")
          .lean();
        await logUpdate({
          entityKind: "purchase",
          title: party?.name || "Açılış borcu",
          detail: `${formatEur(prevGross)} → ${formatEur(nextGross)}`,
          amount: nextGross,
          href: "/borclar",
          entityDate: purchase.date,
        });
      }
      return NextResponse.json(purchase);
    }

    const expense = await Expense.findById(id);
    if (!expense || !expense.isOpening) {
      return NextResponse.json(
        { error: "Açılış gider borcu bulunamadı" },
        { status: 404 }
      );
    }

    if (data.date) expense.date = toUtcNoon(data.date);
    if (data.category) expense.category = data.category;
    if (data.note !== undefined) {
      expense.description =
        data.note.trim() ||
        (expense.partyId
          ? "Açılış personel borcu (sisteme giriş)"
          : "Açılış gider borcu (sisteme giriş)");
    }

    if (data.partyId) {
      const party = await Party.findById(data.partyId).lean();
      if (!party || party.active === false || party.type !== "staff") {
        return NextResponse.json(
          { error: "Personel cari seç" },
          { status: 400 }
        );
      }
      expense.partyId = data.partyId as unknown as typeof expense.partyId;
      expense.category = "maaş";
    }

    const prevNet = roundMoney(expense.amountNet ?? 0);
    const splitPreview = resolveSplit(data, expense.paidAmount ?? 0);
    const paidCheck = splitPreview
      ? roundMoney(splitPreview.paidCash + splitPreview.paidBank)
      : roundMoney(expense.paidAmount ?? 0);

    if (data.amount !== undefined) {
      const amount = roundMoney(data.amount);
      if (paidCheck > amount + 0.0001) {
        return NextResponse.json(
          { error: `Ödeme (${paidCheck} EUR) yeni tutardan büyük olamaz` },
          { status: 400 }
        );
      }
      expense.amountNet = amount;
      expense.vatRate = 0;
    }

    if (touchPayment) {
      const total = roundMoney(expense.amountNet ?? 0);
      const split =
        splitPreview ??
        ({ paidCash: expense.paidAmount ?? 0, paidBank: 0 } as const);
      expense.paidAmount = await syncSplitPayPayments({
        filter: { expenseId: id },
        partyId: expense.partyId,
        total,
        paidCash: split.paidCash,
        paidBank: split.paidBank,
        paymentDate: data.paymentDate
          ? toUtcNoon(data.paymentDate)
          : undefined,
        note: `Açılış gider borcu · ${expense.category}`,
      });
      if (split.paidBank > 0 && split.paidCash <= 0) expense.method = "bank";
      else if (split.paidCash > 0) expense.method = "cash";
    }

    await expense.save();
    const nextNet = roundMoney(expense.amountNet ?? 0);
    if (nextNet !== prevNet) {
      const party = expense.partyId
        ? await Party.findById(expense.partyId).select("name").lean()
        : null;
      await logUpdate({
        entityKind: "expense",
        title: party?.name || expense.category || "Açılış gider",
        detail: `${formatEur(prevNet)} → ${formatEur(nextNet)}`,
        amount: nextNet,
        href: "/borclar",
        entityDate: expense.date,
      });
    }
    return NextResponse.json(expense);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireWriteSession();
  if (error) return error;

  const { id } = await params;
  if (!Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Geçersiz id" }, { status: 400 });
  }

  const source = new URL(req.url).searchParams.get("source");
  if (source !== "purchase" && source !== "expense") {
    return NextResponse.json(
      { error: "source=purchase|expense gerekli" },
      { status: 400 }
    );
  }

  try {
    await connectDb();
    if (source === "purchase") {
      const purchase = await Purchase.findById(id).populate("partyId", "name");
      if (!purchase || !purchase.isOpening) {
        return NextResponse.json(
          { error: "Açılış tedarikçi borcu bulunamadı" },
          { status: 404 }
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
        detail: purchase.note || "açılış borcu",
        amount: purchase.totalGross ?? 0,
        href: "/borclar",
        entityDate: purchase.date,
      });
      await Payment.deleteMany({ purchaseId: id });
      await Purchase.deleteOne({ _id: id });
      return NextResponse.json({ ok: true });
    }

    const expense = await Expense.findById(id);
    if (!expense || !expense.isOpening) {
      return NextResponse.json(
        { error: "Açılış gider borcu bulunamadı" },
        { status: 404 }
      );
    }
    await logDeletion({
      entityKind: "expense",
      title: expense.category || "Gider",
      detail: expense.description || "açılış gider borcu",
      amount: roundMoney(expense.amountNet ?? 0),
      href: "/borclar",
      entityDate: expense.date,
    });
    await Payment.deleteMany({ expenseId: id });
    await Expense.deleteOne({ _id: id });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
