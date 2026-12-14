import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import {
  fetchLastTransmittedInvoice,
  fetchTransmittedByMark,
} from "@/lib/mydata/client";
import { resolveInvoice } from "@/lib/mydata/resolve";
import "@/lib/models/register";

/** GET — son fatura. ?mark=…&date=yyyy-MM-dd ile belirli fatura. */
export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const sp = new URL(req.url).searchParams;
  const mark = sp.get("mark")?.trim() || "";
  const date = sp.get("date")?.trim() || "";

  try {
    await connectDb();
    const invoice = mark
      ? await fetchTransmittedByMark(mark, date || undefined)
      : await fetchLastTransmittedInvoice(3);
    if (!invoice) {
      return NextResponse.json(
        { error: mark ? "Bu MARK bulunamadı" : "Fatura bulunamadı" },
        { status: 404 }
      );
    }
    const resolved = await resolveInvoice(invoice);
    return NextResponse.json(resolved);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "myDATA hatası" },
      { status: 400 }
    );
  }
}
