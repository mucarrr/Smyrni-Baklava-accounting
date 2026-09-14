import { NextResponse } from "next/server";
import { Types } from "mongoose";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { Party } from "@/lib/models/Party";
import { buildPartyStatement } from "@/lib/party-statement";

/** Tek müşteri hesap özeti */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireSession();
  if (error) return error;

  const { id } = await params;
  if (!Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Geçersiz cari" }, { status: 400 });
  }

  const url = new URL(req.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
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

  await connectDb();
  const party = await Party.findById(id).lean();
  if (!party || party.active === false) {
    return NextResponse.json({ error: "Cari bulunamadı" }, { status: 404 });
  }

  try {
    const statement = await buildPartyStatement(party, from, to);
    return NextResponse.json(statement);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
