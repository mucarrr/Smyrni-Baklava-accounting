import { NextResponse } from "next/server";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { buildProductCostReport } from "@/lib/product-cost";

export async function GET() {
  const { error } = await requireSession();
  if (error) return error;

  await connectDb();
  const items = await buildProductCostReport();
  return NextResponse.json({ items });
}
