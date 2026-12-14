import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import {
  athensTodayIso,
  fetchTransmittedByIsoDate,
} from "@/lib/mydata/client";
import { Sale } from "@/lib/models/Sale";
import "@/lib/models/register";

/** GET ?date=yyyy-MM-dd&dateTo=yyyy-MM-dd — iletilen fatura listesi */
export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const sp = new URL(req.url).searchParams;
  const date = sp.get("date") || athensTodayIso();
  const dateTo = sp.get("dateTo") || date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    return NextResponse.json(
      { error: "date / dateTo = yyyy-MM-dd" },
      { status: 400 }
    );
  }

  try {
    await connectDb();
    const invoices = await fetchTransmittedByIsoDate(date, dateTo);
    const marks = invoices.map((i) => i.mark).filter(Boolean);
    const imported = marks.length
      ? await Sale.find({ mydataMark: { $in: marks } })
          .select("mydataMark _id")
          .lean()
      : [];
    const importedByMark = new Map(
      imported.map((s) => [s.mydataMark as string, String(s._id)])
    );

    return NextResponse.json({
      date,
      dateTo,
      count: invoices.length,
      items: invoices.map((inv) => ({
        mark: inv.mark,
        uid: inv.uid,
        issueDate: inv.issueDate,
        series: inv.series,
        aa: inv.aa,
        counterpartName: inv.counterpartName,
        counterpartVat: inv.counterpartVat,
        totalNet: inv.totalNet,
        totalVat: inv.totalVat,
        totalGross: inv.totalGross,
        lineCount: inv.lines.length,
        alreadyImported: importedByMark.has(inv.mark),
        existingSaleId: importedByMark.get(inv.mark) ?? null,
      })),
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "myDATA hatası" },
      { status: 400 }
    );
  }
}
