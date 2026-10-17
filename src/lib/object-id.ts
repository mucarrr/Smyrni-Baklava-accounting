import { Types } from "mongoose";
import { NextResponse } from "next/server";

/** Geçersiz Mongo id → 400; happy path değişmez */
export function parseObjectId(id: string): Types.ObjectId | null {
  if (!Types.ObjectId.isValid(id)) return null;
  return new Types.ObjectId(id);
}

export function invalidIdResponse() {
  return NextResponse.json({ error: "Geçersiz id" }, { status: 400 });
}
