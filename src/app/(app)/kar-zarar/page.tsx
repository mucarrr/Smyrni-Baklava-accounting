"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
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
  currentMonthInput,
} from "@/lib/utils";
import { useRegisterShare } from "@/components/share/ShareContext";
import { readJsonBody, jsonErrorMessage } from "@/lib/http";

type MaterialRow = {
  materialId: string;
  name: string;
  code: string;
  unit: string;
  qty: number;
  net: number;
  gross: number;
};

type CategoryRow = {
  category: string;
  net: number;
  gross: number;
  count: number;
};

type Report = {
  month: string;
  label: string;
  gelir: {
    net: number;
    gross: number;
    salesCount: number;
    invoicedCount: number;
    uninvoicedCount: number;
    cogsSnapshot: number;
  };
  hammadde: {
    net: number;
    gross: number;
    qty: number;
    rows: MaterialRow[];
    movementCount: number;
  };
  gider: {
    net: number;
    gross: number;
    count: number;
    byCategory: CategoryRow[];
    isletme: { net: number; gross: number; count: number };
    demirbas: { net: number; gross: number; count: number };
    extra: { net: number; gross: number; count: number };
  };
  kar: {
    brutNet: number;
    brutGross: number;
    netNet: number;
    netGross: number;
  };
};

function formatPct(value: number): string {
  return new Intl.NumberFormat("tr-TR", {
    maximumFractionDigits: 1,
    minimumFractionDigits: 0,
  }).format(value) + "%";
}

function costPct(cost: number, revenue: number): number | null {
  if (!(revenue > 0.0001)) return null;
  return Math.round((cost / revenue) * 1000) / 10;
}

function buildShareText(r: Report): string {
  const hammaddePct = costPct(r.hammadde.gross, r.gelir.gross);
  const urunPct = costPct(r.gelir.cogsSnapshot, r.gelir.gross);
  const lines = [
    `*Smyrni — Kar / zarar*`,
    r.label,
    "",
    `Gelir (brüt): ${formatEur(r.gelir.gross)}`,
    `Hammadde kullanımı %: ${
      hammaddePct != null ? formatPct(hammaddePct) : "—"
    }`,
    `Ürün maliyeti %: ${
      urunPct != null ? formatPct(urunPct) : "—"
    } (reçete / ciro)`,
    `Hammadde (brüt): ${formatEur(r.hammadde.gross)}`,
    `İşletme giderleri (brüt): ${formatEur(r.gider.isletme?.gross ?? r.gider.gross)}`,
  ];
  if (r.gider.demirbas?.gross) {
    lines.push(`Demirbaş (brüt): ${formatEur(r.gider.demirbas.gross)}`);
  }
  if (r.gider.extra?.gross) {
    lines.push(`EXTRA (brüt): ${formatEur(r.gider.extra.gross)}`);
  }
  lines.push(`*Kar/zarar: ${formatEur(r.kar.netGross)}*`);
  if (r.gider.byCategory.length) {
    lines.push("", "*Giderler:*");
    for (const c of r.gider.byCategory) {
      lines.push(`• ${c.category}: ${formatEur(c.gross)}`);
    }
  }
  let text = lines.join("\n");
  if (text.length > 3500) {
    text = text.slice(0, 3400) + "\n…";
  }
  return text;
}

function ReportBody() {
  const search = useSearchParams();
  const router = useRouter();
  const initial = search.get("month") || currentMonthInput();
  const [month, setMonth] = useState(initial);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useRegisterShare(
    report
      ? {
          title: `Kar / zarar — ${report.label}`,
          text: buildShareText(report),
        }
      : null
  );

  useEffect(() => {
    setLoading(true);
    setError("");
    fetch(`/api/reports/kar-zarar?month=${encodeURIComponent(month)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const data = await readJsonBody<Report>(res);
        if (!res.ok) throw new Error(jsonErrorMessage(data, "Yüklenemedi"));
        setReport(data);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Hata"))
      .finally(() => setLoading(false));
  }, [month]);

  function onMonthChange(v: string) {
    setMonth(v);
    router.replace(`/kar-zarar?month=${encodeURIComponent(v)}`);
  }

  const plRows = useMemo(() => {
    if (!report) return [];
    const isletmeGross = report.gider.isletme?.gross ?? report.gider.gross;
    const demirbasGross = report.gider.demirbas?.gross ?? 0;
    const extraGross = report.gider.extra?.gross ?? 0;
    const rows: {
      label: string;
      amount: number;
      tone: "normal" | "muted" | "sub" | "total";
    }[] = [
      {
        label: "Satış geliri",
        amount: report.gelir.gross,
        tone: "normal",
      },
      {
        label: "(−) Kullanılan hammadde",
        amount: -report.hammadde.gross,
        tone: "muted",
      },
      {
        label: "Brüt kar",
        amount: report.kar.brutGross,
        tone: "sub",
      },
      {
        label: "(−) İşletme giderleri",
        amount: -isletmeGross,
        tone: "muted",
      },
    ];
    if (demirbasGross > 0) {
      rows.push({
        label: "(−) Demirbaş",
        amount: -demirbasGross,
        tone: "muted",
      });
    }
    if (extraGross > 0) {
      rows.push({
        label: "(−) EXTRA",
        amount: -extraGross,
        tone: "muted",
      });
    }
    rows.push({
      label: "Kar / zarar",
      amount: report.kar.netGross,
      tone: "total",
    });
    return rows;
  }, [report]);

  const urunMaliyetiPct = report
    ? costPct(report.gelir.cogsSnapshot, report.gelir.gross)
    : null;
  const hammaddePct = report
    ? costPct(report.hammadde.gross, report.gelir.gross)
    : null;

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Kar / zarar"
          description="Aylık gelir, kullanılan hammadde ve işletme giderleriyle kar-zarar tablosu (KDV dahil brüt)."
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
              <Link href="/kasa" className={btnGhost}>
                Kasa
              </Link>
              <Link href="/stok/rapor" className={btnGhost}>
                Stok raporu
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
            <h1 className="text-xl font-semibold">Smyrni — Kar / zarar</h1>
            <p className="mt-1 text-sm capitalize">{report.label}</p>
            <p className="text-sm text-(--muted)">
              Çıktı: {new Date().toLocaleDateString("tr-TR")}
            </p>
          </div>

          <div className="print:hidden capitalize">
            <h2 className="font-medium">{report.label}</h2>
            <p className="text-sm text-(--muted)">
              {report.gelir.salesCount} satış
              {report.gelir.uninvoicedCount
                ? ` · ${report.gelir.uninvoicedCount} faturasız`
                : ""}
              {" · "}
              {report.hammadde.movementCount} hammadde çıkışı
              {" · "}
              {report.gider.count} gider
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <SummaryCard label="Gelir (brüt)" value={report.gelir.gross} />
            <SummaryCard
              label="Hammadde (brüt)"
              value={report.hammadde.gross}
            />
            <SummaryCard
              label="İşletme gider (brüt)"
              value={report.gider.isletme?.gross ?? report.gider.gross}
            />
            <SummaryCard
              label="Kar / zarar"
              value={report.kar.netGross}
              emphasize
            />
            <PctCard
              label="Hammadde kullanımı %"
              value={hammaddePct}
              hint={
                urunMaliyetiPct != null
                  ? `Ürün maliyeti: ${formatPct(urunMaliyetiPct)}`
                  : undefined
              }
            />
          </div>

          {report.gider.demirbas?.gross || report.gider.extra?.gross ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 print:hidden">
              {report.gider.demirbas?.gross ? (
                <SummaryCard
                  label="Demirbaş (brüt)"
                  value={report.gider.demirbas.gross}
                />
              ) : null}
              {report.gider.extra?.gross ? (
                <SummaryCard
                  label="EXTRA (brüt)"
                  value={report.gider.extra.gross}
                />
              ) : null}
              <SummaryCard
                label="Tüm giderler (brüt)"
                value={report.gider.gross}
              />
            </div>
          ) : null}

          <Panel className="overflow-x-auto print:border print:p-2">
            <h3 className="mb-2 text-sm font-medium">Kar / zarar tablosu</h3>
            <table className="w-full min-w-100 text-left text-sm">
              <thead className="text-(--muted)">
                <tr>
                  <th className="pb-2">Kalem</th>
                  <th className="pb-2 text-right">Tutar (brüt)</th>
                </tr>
              </thead>
              <tbody>
                {plRows.map((row) => (
                  <tr
                    key={row.label}
                    className={`border-t border-(--line) ${
                      row.tone === "total"
                        ? "font-semibold bg-(--accent-soft)"
                        : row.tone === "sub"
                          ? "font-medium"
                          : ""
                    }`}
                  >
                    <td className="py-2.5">{row.label}</td>
                    <td
                      className={`py-2.5 text-right tabular-nums ${
                        row.amount < 0 && row.tone !== "muted"
                          ? "text-red-700"
                          : ""
                      }`}
                    >
                      {formatEur(row.amount)}
                    </td>
                  </tr>
                ))}
                <tr className="border-t border-(--line)">
                  <td className="py-2.5 text-(--muted)">
                    Hammadde kullanımı % (stok / ciro)
                  </td>
                  <td className="py-2.5 text-right font-medium tabular-nums">
                    {hammaddePct != null ? formatPct(hammaddePct) : "—"}
                  </td>
                </tr>
                <tr className="border-t border-(--line)">
                  <td className="py-2.5 text-(--muted)">
                    Ürün maliyeti % (reçete × son alım / ciro)
                  </td>
                  <td className="py-2.5 text-right tabular-nums">
                    {urunMaliyetiPct != null ? formatPct(urunMaliyetiPct) : "—"}
                  </td>
                </tr>
              </tbody>
            </table>
            <p className="mt-2 text-xs text-(--muted)">
              Ürün maliyeti: satış anı reçete maliyeti{" "}
              {formatEur(report.gelir.cogsSnapshot)}. Hammadde: stok tüketimleri{" "}
              {formatEur(report.hammadde.gross)}.
            </p>
          </Panel>

          <Panel className="overflow-x-auto print:border print:p-2">
            <h3 className="mb-2 text-sm font-medium">
              Giderler (kategori)
            </h3>
            <table className="w-full min-w-100 text-left text-sm">
              <thead className="text-(--muted)">
                <tr>
                  <th className="pb-2">Kategori</th>
                  <th className="pb-2 text-right">Adet</th>
                  <th className="pb-2 text-right">Brüt</th>
                </tr>
              </thead>
              <tbody>
                {report.gider.byCategory.map((c) => {
                  const key = c.category.trim().toLocaleLowerCase("tr-TR");
                  const special =
                    key === "demirbaş" ||
                    key === "demirbas" ||
                    key === "extra";
                  return (
                    <tr
                      key={c.category}
                      className={`border-t border-(--line) ${
                        special ? "font-medium bg-(--accent-soft)/40" : ""
                      }`}
                    >
                      <td className="py-2 capitalize">{c.category}</td>
                      <td className="py-2 text-right tabular-nums">{c.count}</td>
                      <td className="py-2 text-right tabular-nums">
                        {formatEur(c.gross)}
                      </td>
                    </tr>
                  );
                })}
                {!report.gider.byCategory.length ? (
                  <tr>
                    <td colSpan={3} className="py-4 text-(--muted)">
                      Bu ay gider yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
              {report.gider.byCategory.length ? (
                <tfoot>
                  <tr className="border-t border-(--line)">
                    <td className="py-2 text-(--muted)" colSpan={2}>
                      İşletme
                    </td>
                    <td className="py-2 text-right tabular-nums text-(--muted)">
                      {formatEur(report.gider.isletme?.gross ?? 0)}
                    </td>
                  </tr>
                  {report.gider.demirbas?.gross ? (
                    <tr className="border-t border-(--line)">
                      <td className="py-2 text-(--muted)" colSpan={2}>
                        Demirbaş
                      </td>
                      <td className="py-2 text-right tabular-nums text-(--muted)">
                        {formatEur(report.gider.demirbas.gross)}
                      </td>
                    </tr>
                  ) : null}
                  {report.gider.extra?.gross ? (
                    <tr className="border-t border-(--line)">
                      <td className="py-2 text-(--muted)" colSpan={2}>
                        EXTRA
                      </td>
                      <td className="py-2 text-right tabular-nums text-(--muted)">
                        {formatEur(report.gider.extra.gross)}
                      </td>
                    </tr>
                  ) : null}
                  <tr className="border-t-2 border-(--line) font-medium">
                    <td className="py-2" colSpan={2}>
                      Toplam
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {formatEur(report.gider.gross)}
                    </td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </Panel>

          <Panel className="overflow-x-auto print:border print:p-2">
            <h3 className="mb-2 text-sm font-medium">
              Kullanılan hammadde
            </h3>
            <table className="w-full min-w-120 text-left text-sm">
              <thead className="text-(--muted)">
                <tr>
                  <th className="pb-2">Malzeme</th>
                  <th className="pb-2">Kod</th>
                  <th className="pb-2 text-right">Miktar</th>
                  <th className="pb-2 text-right">Brüt</th>
                </tr>
              </thead>
              <tbody>
                {report.hammadde.rows.map((r) => (
                  <tr key={r.materialId} className="border-t border-(--line)">
                    <td className="py-2">{r.name}</td>
                    <td className="py-2 text-(--muted)">{r.code}</td>
                    <td className="py-2 text-right tabular-nums">
                      {formatQty(r.qty, r.unit)}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {formatEur(r.gross)}
                    </td>
                  </tr>
                ))}
                {!report.hammadde.rows.length ? (
                  <tr>
                    <td colSpan={4} className="py-4 text-(--muted)">
                      Bu ay hammadde kullanımı yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
              {report.hammadde.rows.length ? (
                <tfoot>
                  <tr className="border-t-2 border-(--line) font-medium">
                    <td className="py-2" colSpan={3}>
                      Toplam
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {formatEur(report.hammadde.gross)}
                    </td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </Panel>
        </div>
      ) : null}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  emphasize,
}: {
  label: string;
  value: number;
  emphasize?: boolean;
}) {
  return (
    <div
      className={`rounded-lg border border-(--line) px-3 py-3 ${emphasize ? "bg-(--accent-soft)" : "bg-(--panel)"}`}
    >
      <div className="text-xs text-(--muted)">{label}</div>
      <div
        className={`mt-1 text-lg font-medium tabular-nums ${
          emphasize && value < 0 ? "text-red-700" : ""
        }`}
      >
        {formatEur(value)}
      </div>
    </div>
  );
}

function PctCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: number | null;
  hint?: string;
}) {
  return (
    <div className="rounded-lg border border-(--line) bg-(--panel) px-3 py-3">
      <div className="text-xs text-(--muted)">{label}</div>
      <div className="mt-1 text-lg font-medium tabular-nums">
        {value != null ? formatPct(value) : "—"}
      </div>
      {hint ? (
        <div className="mt-1 text-xs text-(--muted)">{hint}</div>
      ) : null}
    </div>
  );
}

export default function KarZararPage() {
  return (
    <Suspense
      fallback={<p className="text-sm text-(--muted)">Yükleniyor…</p>}
    >
      <ReportBody />
    </Suspense>
  );
}
