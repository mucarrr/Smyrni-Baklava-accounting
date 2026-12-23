import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { buildStatementsForScope } from "@/lib/party-statement";
import "@/lib/models/register";

const SCOPES = [
  "all",
  "store",
  "wholesale",
  "wholesale_teo",
  "person",
  "supplier",
  "staff",
  "expense",
  "one",
] as const;

/** Toplu / filtreli hesap özeti: müşteri grupları, tedarikçiler veya tek cari */
export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const url = new URL(req.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const scope = (url.searchParams.get("scope") || "all") as (typeof SCOPES)[number];
  const partyId = url.searchParams.get("partyId") || undefined;
  const category = url.searchParams.get("category") || undefined;

  if (
    !from ||
    !to ||
    !/^\d{4}-\d{2}-\d{2}$/.test(from) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(to)
  ) {
    return NextResponse.json(
      { error: "from ve to gerekli (yyyy-MM-dd)" },
      { status: 400 }
    );
  }
  if (from > to) {
    return NextResponse.json(
      { error: "from, to’dan büyük olamaz" },
      { status: 400 }
    );
  }
  if (!(SCOPES as readonly string[]).includes(scope)) {
    return NextResponse.json({ error: "Geçersiz scope" }, { status: 400 });
  }

  try {
    await connectDb();
    const result = await buildStatementsForScope(
      scope,
      from,
      to,
      partyId,
      category
    );
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
