"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { formatEur, formatQty, formatDateTr } from "@/lib/utils";
import { readJsonBody, jsonErrorMessage } from "@/lib/http";

type MonthUse = {
  month: string;
  label: string;
  used: number;
  usedValue: number;
};

type OpeningRow = {
  _id: string;
  type?: string;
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
  usageByMonth: MonthUse[];
};

type MonthlyUsageRow = {
  month: string;
  label: string;
  code: string;
  openingStock: number;
  used: number;
  usedValue: number;
};

type Stats = {
  name: string;
  nameKey: string;
  unit: string;
  qtyOnHand: number;
  openings: OpeningRow[];
  monthlyUsage: MonthlyUsageRow[];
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
        const data = await readJsonBody<Stats>(res);
        if (!res.ok) throw new Error(jsonErrorMessage(data, "Yüklenemedi"));
        if (data) setStats(data);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Hata"));
  }, [nameKey]);

  return (
    <div>
      <PageHeader
        title={stats?.name ?? "Stok ayrıntı"}
        description="Giriş satırları ve aylık kullanım (kod × ay)."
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

          <h3 className="mb-2 rounded-md bg-[#1f6b4a] px-3 py-1.5 text-sm font-semibold text-white">
            Girişler
          </h3>
          <Panel className="mb-6 overflow-x-auto">
            <table className="w-full min-w-180 text-left text-sm">
              <thead className="tone-green">
                <tr>
                  <th className="pb-2 font-medium">Tarih</th>
                  <th className="pb-2 font-medium">Tür</th>
                  <th className="pb-2 font-medium">Kod</th>
                  <th className="pb-2 font-medium">SKT</th>
                  <th className="pb-2 font-medium">Miktar</th>
                  <th className="pb-2 font-medium">Birim fiyat</th>
                  <th className="pb-2 font-medium">KDV tutarı</th>
                  <th className="pb-2 font-medium">Değer (KDV’li)</th>
                  <th className="pb-2 font-medium">Kullanım (aylara göre)</th>
                </tr>
              </thead>
              <tbody>
                {stats.openings.map((r) => (
                  <tr
                    key={r._id}
                    className={`border-t border-(--line) ${r.remainingQty <= 0 ? "opacity-60" : ""}`}
                  >
                    <td className="py-2 align-top">{formatDateTr(r.date)}</td>
                    <td className="py-2 align-top">
                      {r.type === "purchase" ? "Alım" : "Açılış"}
                    </td>
                    <td className="py-2 align-top">{r.code}</td>
                    <td className="py-2 align-top">
                      {r.expiryDate ? formatDateTr(r.expiryDate) : "—"}
                    </td>
                    <td className="py-2 align-top">
                      {formatQty(r.remainingQty, r.unit)}
                      {r.usedQty > 0 ? (
                        <span className="ml-1 text-xs text-(--muted)">
                          (giriş {formatQty(r.originalQty)}
                          {r.remainingQty <= 0 ? ", bitti" : ""})
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2 align-top">{formatEur(r.unitPrice)}</td>
                    <td className="py-2 align-top">{formatEur(r.vatLine)}</td>
                    <td className="py-2 align-top">{formatEur(r.valueGross)}</td>
                    <td className="py-2 align-top">
                      {r.usageByMonth?.length ? (
                        <ul className="space-y-1 text-xs">
                          {r.usageByMonth.map((u) => (
                            <li key={u.month} className="capitalize">
                              <span className="font-medium">{u.label}:</span>{" "}
                              {formatQty(u.used, r.unit)} ·{" "}
                              {formatEur(u.usedValue)}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-(--muted)">—</span>
                      )}
                    </td>
                  </tr>
                ))}
                {!stats.openings.length ? (
                  <tr>
                    <td colSpan={9} className="py-6 text-(--muted)">
                      Henüz giriş yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </Panel>

          <h3 className="mb-2 rounded-md bg-[#9a6412] px-3 py-1.5 text-sm font-semibold text-white">
            Aylık kullanım (kod bazında)
          </h3>
          <Panel className="overflow-x-auto">
            <table className="w-full min-w-140 text-left text-sm">
              <thead className="tone-gold">
                <tr>
                  <th className="pb-2 font-medium">Ay</th>
                  <th className="pb-2 font-medium">Kod</th>
                  <th className="pb-2 font-medium">Ayın 1’i stok</th>
                  <th className="pb-2 font-medium">Kullanılan</th>
                  <th className="pb-2 font-medium">Tutar (KDV’li)</th>
                </tr>
              </thead>
              <tbody>
                {(stats.monthlyUsage ?? []).map((m) => (
                  <tr
                    key={`${m.month}-${m.code}`}
                    className="border-t border-(--line)"
                  >
                    <td className="py-2 capitalize">{m.label}</td>
                    <td className="py-2">{m.code}</td>
                    <td className="py-2">
                      {formatQty(m.openingStock, stats.unit)}
                    </td>
                    <td className="py-2">
                      {formatQty(m.used, stats.unit)}
                    </td>
                    <td className="py-2">{formatEur(m.usedValue)}</td>
                  </tr>
                ))}
                {!(stats.monthlyUsage ?? []).length ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-(--muted)">
                      Henüz aylık kullanım yok.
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
