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
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useRegisterShare } from "@/components/share/ShareContext";
import { readJsonBody, jsonErrorMessage } from "@/lib/http";

type SoldRow = {
  productId: string;
  name: string;
  unit: string;
  category: string;
  qty: number;
  net: number;
  gross: number;
  cogs: number;
  saleCount: number;
};

type PartyRow = {
  partyId: string;
  name: string;
  type: string;
  typeLabel: string;
  qty: number;
  net: number;
  gross: number;
  cogs: number;
  saleCount: number;
};

type FilterParty = {
  _id: string;
  name: string;
  type: string;
  typeLabel: string;
};

type Report = {
  month: string;
  label: string;
  filters: {
    partyId: string | null;
    category: string | null;
    parties: FilterParty[];
    categories: string[];
  };
  rows: SoldRow[];
  byParty: PartyRow[];
  totals: {
    qty: number;
    net: number;
    gross: number;
    cogs: number;
    productCount: number;
    salesCount: number;
    partyCount: number;
  };
};

function buildQuery(month: string, partyId: string, category: string) {
  const q = new URLSearchParams();
  q.set("month", month);
  if (partyId) q.set("partyId", partyId);
  if (category) q.set("category", category);
  return q.toString();
}

function buildShareText(r: Report): string {
  const lines = [
    `*Smyrni — Aylık satılan ürünler*`,
    r.label,
  ];
  if (r.filters.category) lines.push(`Kategori: ${r.filters.category}`);
  if (r.filters.partyId) {
    const p = r.filters.parties.find((x) => x._id === r.filters.partyId);
    if (p) lines.push(`Cari: ${p.name}`);
  }
  lines.push(
    "",
    `Ürün çeşidi: ${r.totals.productCount}`,
    `Satış kaydı: ${r.totals.salesCount}`,
    `Net: ${formatEur(r.totals.net)}`,
    `Brüt: ${formatEur(r.totals.gross)}`,
    `Maliyet: ${formatEur(r.totals.cogs)}`
  );
  if (r.byParty.length) {
    lines.push("", "*Şube / cari:*");
    for (const row of r.byParty.slice(0, 20)) {
      lines.push(
        `• ${row.name} (${row.typeLabel}): ${formatEur(row.gross)}`
      );
    }
  }
  if (r.rows.length) {
    lines.push("", "*Ürünler:*");
    for (const row of r.rows.slice(0, 30)) {
      lines.push(
        `• ${row.name}: ${formatQty(row.qty, row.unit)} — ${formatEur(row.gross)}`
      );
    }
    if (r.rows.length > 30) lines.push("…");
  }
  let text = lines.join("\n");
  if (text.length > 3500) text = text.slice(0, 3400) + "\n…";
  return text;
}

function ReportBody() {
  const search = useSearchParams();
  const router = useRouter();
  const [month, setMonth] = useState(
    search.get("month") || currentMonthInput()
  );
  const [partyId, setPartyId] = useState(search.get("partyId") || "");
  const [category, setCategory] = useState(search.get("category") || "");
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useRegisterShare(
    report
      ? {
          title: `Aylık satılan ürünler — ${report.label}`,
          text: buildShareText(report),
        }
      : null
  );

  useEffect(() => {
    setLoading(true);
    setError("");
    const qs = buildQuery(month, partyId, category);
    fetch(`/api/reports/sold-products?${qs}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await readJsonBody<Report>(res);
        if (!res.ok) throw new Error(jsonErrorMessage(data, "Yüklenemedi"));
        setReport(data);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Hata"))
      .finally(() => setLoading(false));
  }, [month, partyId, category]);

  function pushUrl(next: {
    month?: string;
    partyId?: string;
    category?: string;
  }) {
    const m = next.month ?? month;
    const p = next.partyId ?? partyId;
    const c = next.category ?? category;
    router.replace(`/tepsi/aylik?${buildQuery(m, p, c)}`);
  }

  function onMonthChange(v: string) {
    setMonth(v);
    pushUrl({ month: v });
  }

  function onPartyChange(v: string) {
    setPartyId(v);
    pushUrl({ partyId: v });
  }

  function onCategoryChange(v: string) {
    setCategory(v);
    pushUrl({ category: v });
  }

  const categories = report?.filters.categories ?? [];
  const parties = report?.filters.parties ?? [];
  const partyOptions = useMemo(
    () => [
      { value: "", label: "Tümü" },
      ...parties.map((p) => ({
        value: p._id,
        label: `${p.name} (${p.typeLabel})`,
        keywords: `${p.name} ${p.typeLabel}`,
      })),
    ],
    [parties]
  );

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Aylık satılan ürünler"
          description="Ürün bazında miktar / ciro. Kategori ve cari filtresi; altta şube kırılımı."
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
              <Field label="Kategori">
                <select
                  className={`${inputClass} w-48`}
                  value={category}
                  onChange={(e) => onCategoryChange(e.target.value)}
                >
                  <option value="">Tümü</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Cari / şube">
                <div className="min-w-64">
                  <SearchableSelect
                    value={partyId}
                    onChange={onPartyChange}
                    options={partyOptions}
                    placeholder="Harf yaz, cari süzülür"
                    emptyText="Eşleşen cari yok"
                  />
                </div>
              </Field>
              <button
                type="button"
                className={btnPrimary}
                onClick={() => window.print()}
                disabled={!report || loading}
              >
                Yazdır / PDF
              </button>
              <Link href="/tepsi" className={btnGhost}>
                ← Günlük satışlar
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
                Aylık satılan ürünler
              </h1>
              <p className="text-xs text-[#5a6a60] capitalize">{report.label}</p>
            </div>
            {report.filters.category || report.filters.partyId ? (
              <p className="mt-1 text-sm text-(--muted)">
                {[
                  report.filters.category
                    ? `Kategori: ${report.filters.category}`
                    : null,
                  report.filters.partyId
                    ? `Cari: ${
                        report.filters.parties.find(
                          (p) => p._id === report.filters.partyId
                        )?.name ?? "—"
                      }`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 print:hidden">
            <SummaryCard
              label="Ürün çeşidi"
              value={String(report.totals.productCount)}
              tone="blue"
            />
            <SummaryCard
              label="Satış kaydı"
              value={String(report.totals.salesCount)}
              tone="gold"
            />
            <SummaryCard
              label="Net ciro"
              value={formatEur(report.totals.net)}
              tone="green"
            />
            <SummaryCard
              label="Brüt ciro"
              value={formatEur(report.totals.gross)}
              tone="total"
            />
          </div>

          <section>
            <h3 className="mb-2 rounded-md bg-[#1f6b4a] px-3 py-1.5 text-sm font-semibold text-white capitalize">
              Ürünler — {report.label}
            </h3>
            <Panel className="overflow-x-auto print:border print:p-2">
              <table className="w-full text-left text-sm">
                <thead className="tone-green">
                  <tr>
                    <th className="pb-2 font-medium">Ürün</th>
                    <th className="pb-2 font-medium">Kategori</th>
                    <th className="pb-2 font-medium">Miktar</th>
                    <th className="pb-2 font-medium">Net</th>
                    <th className="pb-2 font-medium">Brüt</th>
                    <th className="pb-2 font-medium">Maliyet</th>
                    <th className="pb-2 font-medium">Satış #</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((r) => (
                    <tr key={r.productId} className="border-t border-(--line)">
                      <td className="py-1.5">{r.name}</td>
                      <td className="py-1.5">{r.category || "—"}</td>
                      <td className="py-1.5">{formatQty(r.qty, r.unit)}</td>
                      <td className="py-1.5">{formatEur(r.net)}</td>
                      <td className="py-1.5">{formatEur(r.gross)}</td>
                      <td className="py-1.5">{formatEur(r.cogs)}</td>
                      <td className="py-1.5">{r.saleCount}</td>
                    </tr>
                  ))}
                  {!report.rows.length ? (
                    <tr>
                      <td colSpan={7} className="py-4 text-(--muted)">
                        Bu filtrede satış yok.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
                {report.rows.length ? (
                  <tfoot>
                    <tr className="bg-[#1f6b4a] font-medium text-white">
                      <td className="px-2 py-2" colSpan={2}>
                        Toplam
                      </td>
                      <td className="py-2">{formatQty(report.totals.qty)}</td>
                      <td className="py-2">{formatEur(report.totals.net)}</td>
                      <td className="py-2">{formatEur(report.totals.gross)}</td>
                      <td className="py-2">{formatEur(report.totals.cogs)}</td>
                      <td className="py-2" />
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </Panel>
          </section>

          <section>
            <h3 className="mb-2 rounded-md bg-[#1d4e89] px-3 py-1.5 text-sm font-semibold text-white capitalize">
              Şube / cari kırılımı — {report.label}
              {report.filters.category
                ? ` (${report.filters.category})`
                : ""}
            </h3>
            <p className="mb-2 text-xs text-(--muted) print:hidden">
              Kategori filtresi burada da geçerli; cari filtresi ürün tablosuna
              uygulanır.
            </p>
            <Panel className="overflow-x-auto print:border print:p-2">
              <table className="w-full text-left text-sm">
                <thead className="tone-blue">
                  <tr>
                    <th className="pb-2 font-medium">Cari</th>
                    <th className="pb-2 font-medium">Tür</th>
                    <th className="pb-2 font-medium">Satış #</th>
                    <th className="pb-2 font-medium">Net</th>
                    <th className="pb-2 font-medium">Brüt</th>
                    <th className="pb-2 font-medium">Maliyet</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byParty.map((r) => (
                    <tr key={r.partyId} className="border-t border-(--line)">
                      <td className="py-1.5">
                        <button
                          type="button"
                          className="text-left hover:text-(--accent) print:pointer-events-none"
                          onClick={() => onPartyChange(r.partyId)}
                        >
                          {r.name}
                        </button>
                      </td>
                      <td className="py-1.5">{r.typeLabel}</td>
                      <td className="py-1.5">{r.saleCount}</td>
                      <td className="py-1.5">{formatEur(r.net)}</td>
                      <td className="py-1.5">{formatEur(r.gross)}</td>
                      <td className="py-1.5">{formatEur(r.cogs)}</td>
                    </tr>
                  ))}
                  {!report.byParty.length ? (
                    <tr>
                      <td colSpan={6} className="py-4 text-(--muted)">
                        Bu ay satış yok.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
                {report.byParty.length ? (
                  <tfoot>
                    <tr className="bg-[#1f6b4a] font-medium text-white">
                      <td className="px-2 py-2" colSpan={3}>
                        Toplam ({report.totals.partyCount} cari)
                      </td>
                      <td className="py-2">
                        {formatEur(
                          report.byParty.reduce((s, r) => s + r.net, 0)
                        )}
                      </td>
                      <td className="py-2">
                        {formatEur(
                          report.byParty.reduce((s, r) => s + r.gross, 0)
                        )}
                      </td>
                      <td className="py-2">
                        {formatEur(
                          report.byParty.reduce((s, r) => s + r.cogs, 0)
                        )}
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

const CARD_TONE = {
  green: { bar: "#1f6b4a", soft: "#e7f3ec", ink: "#143d2b" },
  gold: { bar: "#9a6412", soft: "#fbf3df", ink: "#5c3b08" },
  blue: { bar: "#1d4e89", soft: "#e7f0f8", ink: "#163a66" },
  total: { bar: "#143d2b", soft: "#1f6b4a", ink: "#ffffff" },
} as const;

function SummaryCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: keyof typeof CARD_TONE;
}) {
  const colors = CARD_TONE[tone];
  return (
    <div
      className="rounded-lg border px-3 py-3"
      style={{
        background: colors.soft,
        color: colors.ink,
        borderColor: colors.soft,
      }}
    >
      <div
        className="mb-1 h-1 w-8 rounded-full"
        style={{ background: colors.bar }}
      />
      <div className="text-xs">{label}</div>
      <div className="mt-1 text-lg font-medium tabular-nums">{value}</div>
    </div>
  );
}

export default function AylikSatisPage() {
  return (
    <Suspense
      fallback={<p className="text-sm text-(--muted)">Yükleniyor…</p>}
    >
      <ReportBody />
    </Suspense>
  );
}
