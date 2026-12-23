import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { listExpenseCategories } from "@/lib/party-statement";
import "@/lib/models/register";

export async function GET() {
  const { error } = await requireSession();
  if (error) return error;
  try {
    await connectDb();
    const items = await listExpenseCategories();
    return NextResponse.json(items);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
