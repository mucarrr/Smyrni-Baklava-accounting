"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { formatEur, formatQty, formatDateTr } from "@/lib/utils";

type OpeningRow = {
  _id: string;
  date: string;
  code: string;
  expiryDate: string | null;
  unit: string;
  unitPrice: number;
  vatLine: number;
  valueGross: number;
  originalQty: number;
  usedQty: number;
  remainingQty: number;
  monthOpeningStock: number;
  monthUsed: number;
  monthUsedValue: number;
};

type Stats = {
  name: string;
  nameKey: string;
  unit: string;
  qtyOnHand: number;
  openings: OpeningRow[];
};

export default function StokDetayPage() {
  const params = useParams();
  const nameKey = decodeURIComponent(String(params.nameKey ?? ""));
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!nameKey) return;
    fetch(`/api/stock/by-name?name=${encodeURIComponent(nameKey)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Yüklenemedi");
        setStats(data);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Hata"));
  }, [nameKey]);

  return (
    <div>
      <PageHeader
        title={stats?.name ?? "Stok ayrıntı"}
        description="Tüm girişler (bitenler dahil) ve aylık kullanım özeti."
        actions={
          <Link href="/stok" className="text-sm underline underline-offset-2">
            ← Stok listesi
          </Link>
        }
      />

      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}

      {stats ? (
        <>
          <p className="mb-4 text-sm text-(--muted)">
            Güncel stok:{" "}
            <span className="font-medium text-(--ink)">
              {formatQty(stats.qtyOnHand, stats.unit)}
            </span>
          </p>

          <Panel className="overflow-x-auto">
            <table className="w-full min-w-220 text-left text-sm">
              <thead className="text-(--muted)">
                <tr>
                  <th className="pb-2 font-medium">Tarih</th>
                  <th className="pb-2 font-medium">Kod</th>
                  <th className="pb-2 font-medium">SKT</th>
                  <th className="pb-2 font-medium">Miktar</th>
                  <th className="pb-2 font-medium">Birim fiyat</th>
                  <th className="pb-2 font-medium">KDV tutarı</th>
                  <th className="pb-2 font-medium">Değer (KDV’li)</th>
                  <th className="pb-2 font-medium">Ayın 1’i stok</th>
                  <th className="pb-2 font-medium">Ay içi kullanılan</th>
                  <th className="pb-2 font-medium">Kullanılan tutar (KDV’li)</th>
                </tr>
              </thead>
              <tbody>
                {stats.openings.map((r) => (
                  <tr
                    key={r._id}
                    className={`border-t border-(--line) ${r.remainingQty <= 0 ? "opacity-60" : ""}`}
                  >
                    <td className="py-2">{formatDateTr(r.date)}</td>
                    <td className="py-2">{r.code}</td>
                    <td className="py-2">
                      {r.expiryDate ? formatDateTr(r.expiryDate) : "—"}
                    </td>
                    <td className="py-2">
                      {formatQty(r.remainingQty, r.unit)}
                      {r.usedQty > 0 ? (
                        <span className="ml-1 text-xs text-(--muted)">
                          (giriş {formatQty(r.originalQty)}
                          {r.remainingQty <= 0 ? ", bitti" : ""})
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2">{formatEur(r.unitPrice)}</td>
                    <td className="py-2">{formatEur(r.vatLine)}</td>
                    <td className="py-2">{formatEur(r.valueGross)}</td>
                    <td className="py-2">
                      {formatQty(r.monthOpeningStock, r.unit)}
                    </td>
                    <td className="py-2">
                      {formatQty(r.monthUsed, r.unit)}
                    </td>
                    <td className="py-2">{formatEur(r.monthUsedValue)}</td>
                  </tr>
                ))}
                {!stats.openings.length ? (
                  <tr>
                    <td colSpan={10} className="py-6 text-(--muted)">
                      Henüz giriş yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </Panel>
        </>
      ) : !error ? (
        <p className="text-sm text-(--muted)">Yükleniyor…</p>
      ) : null}
    </div>
  );
}
