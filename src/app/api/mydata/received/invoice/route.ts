import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import {
  fetchLastReceivedInvoice,
  fetchReceivedByMark,
} from "@/lib/mydata/client";
import { resolvePurchaseInvoice } from "@/lib/mydata/resolve-purchase";
import "@/lib/models/register";

/** GET ?mark=&date= — gelen fatura detay + malzeme eşleme */
export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const sp = new URL(req.url).searchParams;
  const mark = sp.get("mark")?.trim() || "";
  const date = sp.get("date")?.trim() || "";

  try {
    await connectDb();
    const invoice = mark
      ? await fetchReceivedByMark(mark, date || undefined)
      : await fetchLastReceivedInvoice(7);
    if (!invoice) {
      return NextResponse.json(
        { error: mark ? "Bu MARK bulunamadı" : "Gelen fatura bulunamadı" },
        { status: 404 }
      );
    }
    const resolved = await resolvePurchaseInvoice(invoice);
    return NextResponse.json(resolved);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "myDATA hatası" },
      { status: 400 }
    );
  }
}
