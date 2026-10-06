import Link from "next/link";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { formatDateTr } from "@/lib/utils";
import {
  getRecentActivity,
  activityAmountLabel,
  type ActivityKind,
} from "@/lib/recent-activity";

export const dynamic = "force-dynamic";

const KIND_CLASS: Record<ActivityKind, string> = {
  sale: "bg-emerald-50 text-emerald-800",
  purchase: "bg-sky-50 text-sky-800",
  payment: "bg-amber-50 text-amber-900",
  expense: "bg-rose-50 text-rose-800",
  stock: "bg-stone-100 text-stone-700",
  deletion: "bg-red-100 text-red-800",
  update: "bg-violet-50 text-violet-800",
};

function formatAt(d: Date): string {
  return d.toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function HareketlerPage() {
  let items: Awaited<ReturnType<typeof getRecentActivity>> = [];
  let error = "";

  try {
    items = await getRecentActivity(100);
  } catch {
    error = "Hareketler yüklenemedi. MongoDB bağlantısını kontrol et.";
  }

  return (
    <div>
      <PageHeader
        title="Son hareketler"
        description="Sisteme girilen, düzeltilen ve silinen son 100 kayıt (satış, alım, tahsilat/ödeme, gider, stok). Kim yaptı bilgisi yok."
      />

      {error ? (
        <Panel className="mb-4 border-amber-400 bg-amber-50 text-amber-950">
          {error}
        </Panel>
      ) : null}

      <Panel>
        <div className="mb-3 rounded-md bg-[#1d4e89] px-3 py-1.5 text-sm font-semibold text-white">
          Son 100 kayıt
        </div>
        {items.length === 0 && !error ? (
          <p className="text-sm text-(--muted)">Henüz hareket yok.</p>
        ) : (
          <ul className="divide-y divide-(--line) text-sm">
            {items.map((item) => {
              const amount = activityAmountLabel(item);
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-start justify-between gap-3 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-xs font-medium ${KIND_CLASS[item.kind]}`}
                      >
                        {item.kindLabel}
                      </span>
                      <Link
                        href={item.href}
                        className={`font-medium hover:text-(--accent) hover:underline ${item.kind === "deletion" ? "line-through opacity-80" : ""}`}
                      >
                        {item.title}
                      </Link>
                    </div>
                    <p className="mt-0.5 text-(--muted)">
                      {item.detail}
                      <span className="mx-1.5">·</span>
                      belge {formatDateTr(item.date)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    {amount ? (
                      <div className="tabular-nums font-medium">{amount}</div>
                    ) : null}
                    <div className="text-xs text-(--muted) tabular-nums">
                      {formatAt(item.at)}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      {items.length > 0 ? (
        <p className="mt-3 text-xs text-(--muted)">
          Sıra: kaydın yazılma / silinme zamanı. Silinenler kırmızı “Silindi”
          etiketiyle görünür.
        </p>
      ) : null}
    </div>
  );
}
