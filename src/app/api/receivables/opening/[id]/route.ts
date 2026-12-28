import { NextResponse } from "next/server";
import { z } from "zod";
import { Types } from "mongoose";
import { connectDb } from "@/lib/mongodb";
import { requireWriteSession } from "@/lib/api";
import { Sale } from "@/lib/models/Sale";
import { Party, isReceivablePartyType } from "@/lib/models/Party";
import { Payment } from "@/lib/models/Payment";
import { roundMoney } from "@/lib/vat";
import {
  adjustOpeningCredit,
  reallocatePartyReceives,
  settleCustomerExcess,
} from "@/lib/customer-credit";
import { formatEur } from "@/lib/utils";
import { logDeletion, logUpdate } from "@/lib/activity-log";

const schema = z.object({
  partyId: z.string().min(1).optional(),
  date: z.string().min(1).optional(),
  amount: z
    .number()
    .refine((n) => Math.abs(n) > 0.0001, "Tutar 0 olamaz")
    .optional(),
  note: z.string().optional(),
  /** Peşin tahsilat tutarı (0 = tahsilatı kaldır) */
  paidAmount: z.number().min(0).optional(),
  paymentMethod: z.enum(["cash", "bank"]).optional(),
  paymentDate: z.string().min(1).optional(),
});

function toUtcNoon(dateStr: string) {
  return new Date(
    dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00.000Z`
  );
}

/** Açılış alacağı düzenle (tutar + peşin tahsilat yöntemi dahil) */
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
    const sale = await Sale.findById(id);
    if (!sale || !sale.isOpening) {
      return NextResponse.json(
        { error: "Açılış alacağı bulunamadı" },
        { status: 404 }
      );
    }

    const data = parsed.data;
    const prevTotal = roundMoney(sale.totalRevenue ?? 0);
    const nextAmount =
      data.amount !== undefined ? roundMoney(data.amount) : prevTotal;

    if (prevTotal < -0.0001 && nextAmount > 0.0001) {
      await adjustOpeningCredit(String(sale.partyId), roundMoney(prevTotal));
      sale.paidAmount = 0;
    }

    if (nextAmount < -0.0001) {
      const payments = await Payment.find({
        saleId: id,
        direction: "receive",
      }).lean();
      if (payments.length && nextAmount < -0.0001) {
        return NextResponse.json(
          { error: "Peşin tahsilatı olan açılış eksi yazılamaz" },
          { status: 400 }
        );
      }
      if (data.paidAmount !== undefined && data.paidAmount > 0.0001 && nextAmount < -0.0001) {
        return NextResponse.json(
          { error: "Eksi açılışta peşin tahsilat olmaz" },
          { status: 400 }
        );
      }
      const prevPartyId = String(sale.partyId);
      const nextPartyId = data.partyId || prevPartyId;
      if (nextPartyId === prevPartyId) {
        await adjustOpeningCredit(
          prevPartyId,
          roundMoney(Math.max(0, -nextAmount) - Math.max(0, -prevTotal))
        );
      } else {
        await adjustOpeningCredit(prevPartyId, roundMoney(-Math.max(0, -prevTotal)));
        await adjustOpeningCredit(nextPartyId, roundMoney(Math.max(0, -nextAmount)));
      }
      if (data.partyId) sale.partyId = data.partyId as unknown as typeof sale.partyId;
      if (data.date) sale.date = toUtcNoon(data.date);
      if (data.note !== undefined) {
        sale.note = data.note.trim() || "Açılış avansı (fazla ödeme)";
      }
      sale.totalRevenue = nextAmount;
      sale.totalNet = nextAmount;
      sale.totalCogs = 0;
      sale.invoiced = false;
      sale.lines = [];
      sale.paidAmount = nextAmount < 0 ? 0 : sale.paidAmount;
      await sale.save();
      const partyName = await Party.findById(sale.partyId).select("name").lean();
      await logUpdate({
        entityKind: "sale",
        title: partyName?.name || "Açılış alacağı",
        detail: `${formatEur(prevTotal)} → ${formatEur(nextAmount)}`,
        amount: nextAmount,
        href: "/alacaklar",
        entityDate: sale.date,
      });
      return NextResponse.json(sale);
    }

    if (data.partyId) {
      const party = await Party.findById(data.partyId).lean();
      if (!party || party.active === false) {
        return NextResponse.json({ error: "Cari bulunamadı" }, { status: 404 });
      }
      if (!isReceivablePartyType(party.type)) {
        return NextResponse.json(
          { error: "Yalnızca şube / toptan / toptan TEO / şahıs" },
          { status: 400 }
        );
      }
      sale.partyId = data.partyId as unknown as typeof sale.partyId;
    }

    if (data.date) sale.date = toUtcNoon(data.date);
    if (data.note !== undefined) {
      sale.note = data.note.trim() || "Açılış alacağı (sisteme giriş)";
    }

    if (data.amount !== undefined) {
      const amount = roundMoney(data.amount);
      sale.totalRevenue = amount;
      sale.totalNet = amount;
      sale.totalCogs = 0;
      sale.invoiced = false;
      sale.lines = [];
    }

    const touchPayment =
      data.paidAmount !== undefined ||
      data.paymentMethod !== undefined ||
      data.paymentDate !== undefined;

    if (touchPayment) {
      const total = roundMoney(sale.totalRevenue ?? 0);
      const newPaid =
        data.paidAmount !== undefined
          ? roundMoney(data.paidAmount)
          : roundMoney(sale.paidAmount ?? 0);

      const payments = await Payment.find({
        saleId: id,
        direction: "receive",
      }).sort({ date: 1, createdAt: 1 });
      const oldCash = roundMoney(
        payments.reduce((s, p) => s + (p.amount ?? 0), 0)
      );
      const oldExcess = roundMoney(
        Math.max(0, oldCash - roundMoney(sale.paidAmount ?? 0))
      );
      const booked = roundMoney(Math.min(newPaid, total));
      const newExcess = roundMoney(Math.max(0, newPaid - booked));

      if (newPaid <= 0.0001) {
        await Payment.deleteMany({ saleId: id, direction: "receive" });
        sale.paidAmount = 0;
        if (oldExcess > 0.0001) {
          await Party.updateOne(
            { _id: sale.partyId, saleCredit: { $gte: oldExcess - 0.0001 } },
            { $inc: { saleCredit: -oldExcess } }
          );
        }
      } else {
        const method = data.paymentMethod ?? payments[0]?.method ?? "cash";
        const payDate = data.paymentDate
          ? toUtcNoon(data.paymentDate)
          : payments[0]?.date ?? sale.date;

        if (payments.length === 0) {
          await Payment.create({
            partyId: sale.partyId,
            direction: "receive",
            amount: newPaid,
            method,
            date: payDate,
            saleId: sale._id,
            note: "Açılış alacağı tahsilatı",
          });
        } else {
          const first = payments[0];
          first.amount = newPaid > 0 ? newPaid : first.amount;
          first.method = method;
          first.date = payDate;
          first.partyId = sale.partyId;
          first.note = first.note || "Açılış alacağı tahsilatı";
          await first.save();
          if (payments.length > 1) {
            const extraIds = payments.slice(1).map((p) => p._id);
            await Payment.deleteMany({ _id: { $in: extraIds } });
          }
        }
        sale.paidAmount = booked;
        const delta = roundMoney(newExcess - oldExcess);
        const partyId = String(sale.partyId);
        if (delta > 0.0001) {
          await settleCustomerExcess(partyId, delta, String(sale._id));
        } else if (delta < -0.0001) {
          await Party.updateOne(
            { _id: partyId, saleCredit: { $gte: -delta - 0.0001 } },
            { $inc: { saleCredit: delta } }
          );
        }
      }
    } else if (data.partyId) {
      await Payment.updateMany(
        { saleId: id, direction: "receive" },
        { $set: { partyId: sale.partyId } }
      );
    }

    const overNow = roundMoney(
      (sale.paidAmount ?? 0) - (sale.totalRevenue ?? 0)
    );
    if (!touchPayment && overNow > 0.0001) {
      sale.paidAmount = roundMoney(sale.totalRevenue ?? 0);
      await settleCustomerExcess(String(sale.partyId), overNow, String(sale._id));
    }

    await sale.save();
    const nextTotal = roundMoney(sale.totalRevenue ?? 0);
    const party = await Party.findById(sale.partyId).select("name").lean();
    await logUpdate({
      entityKind: "sale",
      title: party?.name || "Açılış alacağı",
      detail:
        Math.abs(prevTotal - nextTotal) > 0.009
          ? `${formatEur(prevTotal)} → ${formatEur(nextTotal)}`
          : "açılış alacağı",
      amount: nextTotal,
      href: "/alacaklar",
      entityDate: sale.date,
    });
    return NextResponse.json(sale);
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
    const sale = await Sale.findById(id).populate("partyId", "name");
    if (!sale || !sale.isOpening) {
      return NextResponse.json(
        { error: "Açılış alacağı bulunamadı" },
        { status: 404 }
      );
    }
    const party =
      sale.partyId && typeof sale.partyId === "object" && "name" in sale.partyId
        ? String((sale.partyId as { name?: string }).name ?? "—")
        : "—";
    await logDeletion({
      entityKind: "sale",
      title: party,
      detail: sale.note || "açılış alacağı",
      amount: sale.totalRevenue ?? 0,
      href: "/alacaklar",
      entityDate: sale.date,
    });
    if ((sale.totalRevenue ?? 0) < -0.0001) {
      await adjustOpeningCredit(
        String(sale.partyId),
        roundMoney(sale.totalRevenue ?? 0)
      );
    }
    const partyId = String(
      sale.partyId && typeof sale.partyId === "object" && "_id" in sale.partyId
        ? (sale.partyId as { _id: unknown })._id
        : sale.partyId
    );
    await Payment.deleteMany({ saleId: id });
    await Sale.deleteOne({ _id: id });
    await reallocatePartyReceives(partyId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
