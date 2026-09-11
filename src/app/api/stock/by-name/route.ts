import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import {
  productDetailByNameKey,
  materialNameKey,
} from "@/lib/stock-monthly";

export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const nameKey = new URL(req.url).searchParams.get("name");
  if (!nameKey?.trim()) {
    return NextResponse.json({ error: "name gerekli" }, { status: 400 });
  }

  await connectDb();
  const stats = await productDetailByNameKey(materialNameKey(nameKey));
  if (!stats) {
    return NextResponse.json({ error: "Hammadde bulunamadı" }, { status: 404 });
  }
  return NextResponse.json(stats);
}
