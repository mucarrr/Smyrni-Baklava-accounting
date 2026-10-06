"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import {
  PageHeader,
  Panel,
  Field,
  inputClass,
  btnPrimary,
  btnGhost,
} from "@/components/ui/primitives";
import {
  formatEur,
  formatQty,
  formatDateTr,
  currentMonthInput,
} from "@/lib/utils";
import { readJsonBody, jsonErrorMessage } from "@/lib/http";

type ReportRow = {
  _id: string;
  date: string;
  type: string;
  name: string;
  code: string;
  unit: string;
  qty: number;
  unitPrice: number;
  vatLine: number;
  valueGross: number;
  note: string;
};

type Report = {
  month: string;
  label: string;
  incoming: ReportRow[];
  used: ReportRow[];
  totals: {
    incomingQty: number;
    incomingValue: number;
    usedQty: number;
    usedValue: number;
  };
};

function typeLabel(t: string) {
  if (t === "opening") return "Açılış";
  if (t === "purchase") return "Alım";
  if (t === "consume") return "Kullanım";
  return t;
}

function ReportBody() {
  const search = useSearchParams();
  const router = useRouter();
  const initial = search.get("month") || currentMonthInput();
  const [month, setMonth] = useState(initial);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    setError("");
    fetch(`/api/stock/monthly-report?month=${encodeURIComponent(month)}`)
      .then(async (res) => {
        const data = await readJsonBody<Report>(res);
        if (!res.ok) throw new Error(jsonErrorMessage(data, "Yüklenemedi"));
        if (data) setReport(data);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Hata"))
      .finally(() => setLoading(false));
  }, [month]);

  function onMonthChange(v: string) {
    setMonth(v);
    router.replace(`/stok/rapor?month=${encodeURIComponent(v)}`);
  }

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Aylık stok çıktısı"
          description="Seçilen aydaki gelen ve kullanılan ürün listesi."
          actions={
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Ay">
                <input
                  className={`${inputClass} w-44`}
                  type="month"
                  value={month}
                  onChange={(e) => onMonthChange(e.target.value)}
                />
              </Field>
              <button
                type="button"
                className={btnPrimary}
                onClick={() => window.print()}
                disabled={!report || loading}
              >
                Yazdır / PDF
              </button>
              <Link href="/stok" className={btnGhost}>
                ← Stok
              </Link>
            </div>
          }
        />
      </div>

      {error ? (
        <p className="mb-3 text-sm text-red-700 print:hidden">{error}</p>
      ) : null}
      {loading ? (
        <p className="text-sm text-(--muted) print:hidden">Yükleniyor…</p>
      ) : null}

      {report ? (
        <div className="space-y-6 print:space-y-4">
          <div className="hidden print:block">
            <div className="mb-3 border-b-2 border-[#1f6b4a] pb-2">
              <p className="text-[10px] font-medium tracking-[0.14em] text-[#1f6b4a]">
                SMYRNI
              </p>
              <h1 className="text-lg leading-tight font-semibold">
                Aylık stok çıktısı
              </h1>
              <p className="text-xs text-[#5a6a60] capitalize">{report.label}</p>
            </div>
          </div>

          <section>
            <h3 className="mb-2 rounded-md bg-[#1f6b4a] px-3 py-1.5 text-sm font-semibold text-white capitalize">
              Gelen ürünler — {report.label}
            </h3>
            <Panel className="overflow-x-auto print:border print:p-2">
              <table className="w-full text-left text-sm">
                <thead className="tone-green">
                  <tr>
                    <th className="pb-2 font-medium">Tarih</th>
                    <th className="pb-2 font-medium">Tür</th>
                    <th className="pb-2 font-medium">Ürün</th>
                    <th className="pb-2 font-medium">Kod</th>
                    <th className="pb-2 font-medium">Miktar</th>
                    <th className="pb-2 font-medium">Birim fiyat</th>
                    <th className="pb-2 font-medium">KDV</th>
                    <th className="pb-2 font-medium">Değer (KDV’li)</th>
                  </tr>
                </thead>
                <tbody>
                  {report.incoming.map((r) => (
                    <tr key={r._id} className="border-t border-(--line)">
                      <td className="py-1.5">{formatDateTr(r.date)}</td>
                      <td className="py-1.5">{typeLabel(r.type)}</td>
                      <td className="py-1.5">{r.name}</td>
                      <td className="py-1.5">{r.code}</td>
                      <td className="py-1.5">
                        {formatQty(r.qty, r.unit)}
                      </td>
                      <td className="py-1.5">{formatEur(r.unitPrice)}</td>
                      <td className="py-1.5">{formatEur(r.vatLine)}</td>
                      <td className="py-1.5">{formatEur(r.valueGross)}</td>
                    </tr>
                  ))}
                  {!report.incoming.length ? (
                    <tr>
                      <td colSpan={8} className="py-4 text-(--muted)">
                        Bu ay giriş yok.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
                {report.incoming.length ? (
                  <tfoot>
                    <tr className="border-t border-(--line) font-medium">
                      <td className="py-2" colSpan={7}>
                        Toplam değer
                      </td>
                      <td className="py-2">
                        {formatEur(report.totals.incomingValue)}
                      </td>
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </Panel>
          </section>

          <section>
            <h3 className="mb-2 rounded-md bg-[#9a6412] px-3 py-1.5 text-sm font-semibold text-white capitalize">
              Kullanılan ürünler — {report.label}
            </h3>
            <Panel className="overflow-x-auto print:border print:p-2">
              <table className="w-full text-left text-sm">
                <thead className="tone-gold">
                  <tr>
                    <th className="pb-2 font-medium">Tarih</th>
                    <th className="pb-2 font-medium">Ürün</th>
                    <th className="pb-2 font-medium">Kod</th>
                    <th className="pb-2 font-medium">Miktar</th>
                    <th className="pb-2 font-medium">Birim fiyat</th>
                    <th className="pb-2 font-medium">KDV</th>
                    <th className="pb-2 font-medium">Değer (KDV’li)</th>
                  </tr>
                </thead>
                <tbody>
                  {report.used.map((r) => (
                    <tr key={r._id} className="border-t border-(--line)">
                      <td className="py-1.5">{formatDateTr(r.date)}</td>
                      <td className="py-1.5">{r.name}</td>
                      <td className="py-1.5">{r.code}</td>
                      <td className="py-1.5">
                        {formatQty(r.qty, r.unit)}
                      </td>
                      <td className="py-1.5">{formatEur(r.unitPrice)}</td>
                      <td className="py-1.5">{formatEur(r.vatLine)}</td>
                      <td className="py-1.5">{formatEur(r.valueGross)}</td>
                    </tr>
                  ))}
                  {!report.used.length ? (
                    <tr>
                      <td colSpan={7} className="py-4 text-(--muted)">
                        Bu ay kullanım yok.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
                {report.used.length ? (
                  <tfoot>
                    <tr className="border-t border-(--line) font-medium">
                      <td className="py-2" colSpan={6}>
                        Toplam değer
                      </td>
                      <td className="py-2">
                        {formatEur(report.totals.usedValue)}
                      </td>
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </Panel>
          </section>
        </div>
      ) : null}
    </div>
  );
}

export default function StokAylikRaporPage() {
  return (
    <Suspense
      fallback={<p className="text-sm text-(--muted)">Yükleniyor…</p>}
    >
      <ReportBody />
    </Suspense>
  );
}
