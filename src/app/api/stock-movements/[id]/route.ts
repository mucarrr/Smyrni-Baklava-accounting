import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDb } from "@/lib/mongodb";
import { requireSession } from "@/lib/api";
import { updateOpeningMovement } from "@/lib/stock";

const patchSchema = z.object({
  date: z.string().min(1),
  qty: z.number().positive(),
  unitPrice: z.number().min(0),
  code: z.string().optional(),
  expiryDate: z.string().optional().nullable(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireSession();
  if (error) return error;

  const { id } = await params;
  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    await connectDb();
    const { date, expiryDate, ...rest } = parsed.data;
    const movement = await updateOpeningMovement(id, {
      ...rest,
      date: new Date(date.includes("T") ? date : `${date}T12:00:00.000Z`),
      expiryDate:
        expiryDate === null || expiryDate === ""
          ? null
          : expiryDate
            ? new Date(
                expiryDate.includes("T")
                  ? expiryDate
                  : `${expiryDate}T12:00:00.000Z`
              )
            : undefined,
    });
    return NextResponse.json(movement);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Hata" },
      { status: 400 }
    );
  }
}
