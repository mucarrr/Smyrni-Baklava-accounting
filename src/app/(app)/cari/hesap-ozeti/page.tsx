"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  PageHeader,
  Panel,
  Field,
  inputClass,
  btnGhost,
  btnPrimary,
} from "@/components/ui/primitives";
import {
  formatEur,
  formatDateTr,
  formatQty,
  todayInputValue,
  currentMonthInput,
} from "@/lib/utils";
import {
  useRegisterShare,
  shareViaWhatsApp,
  shareViaNative,
  copyShareText,
  truncateShareText,
} from "@/components/share/ShareContext";
import { readJsonBody, jsonErrorMessage } from "@/lib/http";

type Party = { _id: string; name: string; type?: string };

type Scope = "all" | "store" | "wholesale" | "wholesale_teo" | "person" | "one";

type StatementSale = {
  id: string;
  date: string;
  totalRevenue: number;
  linesLabel: string;
  lines: {
    productName: string;
    unit: string;
    qty: number;
    unitPrice: number;
    lineTotal: number;
  }[];
};

type StatementPayment = {
  id: string;
  date: string;
  amount: number;
  methodLabel: string;
  note: string;
};

type DayRow = {
  dateKey: string;
  salesTotal: number;
  paidTotal: number;
  sales: StatementSale[];
  payments: StatementPayment[];
};

type Statement = {
  party: {
    id: string;
    name: string;
    typeLabel: string;
    customerCode: string;
    code: string;
  };
  from: string;
  to: string;
  openingBalance: number;
  periodSalesTotal: number;
  periodCiroTotal: number;
  periodOpeningSalesTotal: number;
  periodPaidTotal: number;
  closingBalance: number;
  sales: StatementSale[];
  payments: StatementPayment[];
  daily: DayRow[];
};

type BulkResult = {
  scope: Scope;
  scopeLabel: string;
  from: string;
  to: string;
  statements: Statement[];
};

function monthBounds(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const from = `${y}-${String(m).padStart(2, "0")}-01`;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const to = `${y}-${String(m).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
  return { from, to };
}

function appendSaleDetails(lines: string[], sales: StatementSale[]) {
  if (!sales.length) return;
  lines.push("", "*Satış detayı:*");
  for (const s of sales) {
    lines.push(
      `${formatDateTr(s.date)} — sevkiyat ${formatEur(s.totalRevenue)}`
    );
    if (s.lines?.length) {
      for (const l of s.lines) {
        lines.push(
          `• ${l.productName}: ${formatQty(l.qty, l.unit)} × ${formatEur(l.unitPrice)} = ${formatEur(l.lineTotal)}`
        );
      }
    } else if (s.linesLabel) {
      lines.push(`• ${s.linesLabel}`);
    }
  }
}

function buildShareText(result: BulkResult): string {
  const lines: string[] = [
    `*Smyrni — Hesap özeti*`,
    `${result.scopeLabel}`,
    `Dönem: ${formatDateTr(result.from)} – ${formatDateTr(result.to)}`,
    "",
  ];

  const totalClosing = result.statements.reduce(
    (s, x) => s + x.closingBalance,
    0
  );
  const totalSales = result.statements.reduce(
    (s, x) => s + (x.periodCiroTotal ?? x.periodSalesTotal),
    0
  );
  const totalOpeningSales = result.statements.reduce(
    (s, x) => s + (x.periodOpeningSalesTotal ?? 0),
    0
  );
  const totalPaid = result.statements.reduce(
    (s, x) => s + x.periodPaidTotal,
    0
  );

  if (result.statements.length > 1) {
    lines.push(
      `Ciro (brüt): ${formatEur(totalSales)}`,
      ...(totalOpeningSales > 0.0001
        ? [`Açılış alacağı (dönem): ${formatEur(totalOpeningSales)}`]
        : []),
      `Tahsilat: ${formatEur(totalPaid)}`,
      `*Toplam kalan borç: ${formatEur(totalClosing)}*`,
      "",
      "*Müşteri | Tip | Ciro | Tahsilat | Borç:*"
    );
    for (const st of result.statements) {
      lines.push(
        `${st.party.name} | ${st.party.typeLabel} | ${formatEur(st.periodCiroTotal ?? st.periodSalesTotal)} | ${formatEur(st.periodPaidTotal)} | ${formatEur(st.closingBalance)}`
      );
    }
    // Toplu özet sonrası müşteri bazlı satış detayı (kısaltma truncateShareText ile)
    for (const st of result.statements) {
      if (!st.sales.length) continue;
      lines.push("", `*— ${st.party.name} —*`);
      appendSaleDetails(lines, st.sales);
    }
  } else if (result.statements[0]) {
    const data = result.statements[0];
    lines.push(
      `${data.party.name} (${data.party.typeLabel})`,
      `Açılış: ${formatEur(data.openingBalance)}`,
      `Ciro (brüt): ${formatEur(data.periodCiroTotal ?? data.periodSalesTotal)}`,
      ...(data.periodOpeningSalesTotal > 0.0001
        ? [
            `Açılış alacağı (dönem): ${formatEur(data.periodOpeningSalesTotal)}`,
          ]
        : []),
      `Tahsilat: ${formatEur(data.periodPaidTotal)}`,
      `*Kalan borç: ${formatEur(data.closingBalance)}*`
    );
    appendSaleDetails(lines, data.sales);
    if (data.daily.length) {
      lines.push("", "*Günlük özet:*");
      for (const d of data.daily) {
        const products = d.sales.length
          ? d.sales.map((s) => s.linesLabel).join(" · ")
          : "—";
        const pay =
          d.paidTotal > 0 ? ` | ödeme ${formatEur(d.paidTotal)}` : "";
        lines.push(
          `${formatDateTr(d.dateKey)}: ${products} | satış ${formatEur(d.salesTotal)}${pay}`
        );
      }
    }
    if (data.payments.length) {
      lines.push("", "*Tahsilatlar:*");
      for (const p of data.payments) {
        lines.push(
          `${formatDateTr(p.date)}: ${formatEur(p.amount)} (${p.methodLabel})`
        );
      }
    }
  }

  return truncateShareText(lines.join("\n"), 5500);
}

export default function HesapOzetiPage() {
  const [parties, setParties] = useState<Party[]>([]);
  const [scope, setScope] = useState<Scope>("all");
  const [partyId, setPartyId] = useState("");
  const [from, setFrom] = useState(() => monthBounds(currentMonthInput()).from);
  const [to, setTo] = useState(() => todayInputValue());
  const [data, setData] = useState<BulkResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [shareMsg, setShareMsg] = useState("");

  useRegisterShare(
    data
      ? {
          title: `Hesap özeti — ${data.scopeLabel}`,
          text: buildShareText(data),
        }
      : null
  );

  const stores = useMemo(
    () => parties.filter((p) => p.type === "store"),
    [parties]
  );
  const wholesales = useMemo(
    () => parties.filter((p) => p.type === "wholesale"),
    [parties]
  );
  const wholesaleTeos = useMemo(
    () => parties.filter((p) => p.type === "wholesale_teo"),
    [parties]
  );
  const persons = useMemo(
    () => parties.filter((p) => p.type === "person"),
    [parties]
  );

  useEffect(() => {
    fetch("/api/parties?type=store,wholesale,wholesale_teo,person")
      .then((r) => readJsonBody(r))
      .then((list) => {
        if (Array.isArray(list)) setParties(list);
      });
  }, []);

  async function loadStatement(e?: React.FormEvent) {
    e?.preventDefault();
    if (scope === "one" && !partyId) {
      setError("Müşteri seç");
      return;
    }
    setLoading(true);
    setError("");
    setData(null);
    const qs = new URLSearchParams({ from, to, scope });
    if (scope === "one") qs.set("partyId", partyId);
    const res = await fetch(`/api/parties/statements?${qs}`);
    const json = await readJsonBody<BulkResult>(res);
    setLoading(false);
    if (!res.ok) {
      setError(jsonErrorMessage(json, "Yüklenemedi"));
      return;
    }
    setData(json);
    setShareMsg("");
  }

  function setThisMonth() {
    const b = monthBounds(currentMonthInput());
    setFrom(b.from);
    setTo(todayInputValue());
  }

  async function shareWhatsApp() {
    if (!data) return;
    shareViaWhatsApp(buildShareText(data));
    setShareMsg("WhatsApp açıldı — kişiyi seçip gönder.");
  }

  async function shareNative() {
    if (!data) return;
    const text = buildShareText(data);
    const result = await shareViaNative(
      `Hesap özeti — ${data.scopeLabel}`,
      text
    );
    if (result === "shared") setShareMsg("Paylaşıldı.");
    else if (result === "copied")
      setShareMsg("Metin panoya kopyalandı — WhatsApp’a yapıştır.");
    else if (result === "failed")
      setShareMsg("Paylaşım desteklenmiyor — Yazdır / PDF kullan.");
  }

  async function copyText() {
    if (!data) return;
    try {
      await copyShareText(buildShareText(data));
      setShareMsg("Metin panoya kopyalandı.");
    } catch {
      setShareMsg("Kopyalanamadı.");
    }
  }

  const totals = useMemo(() => {
    if (!data?.statements.length) return null;
    return {
      opening: data.statements.reduce((s, x) => s + x.openingBalance, 0),
      sales: data.statements.reduce(
        (s, x) => s + (x.periodCiroTotal ?? x.periodSalesTotal),
        0
      ),
      openingSales: data.statements.reduce(
        (s, x) => s + (x.periodOpeningSalesTotal ?? 0),
        0
      ),
      paid: data.statements.reduce((s, x) => s + x.periodPaidTotal, 0),
      closing: data.statements.reduce((s, x) => s + x.closingBalance, 0),
    };
  }, [data]);

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Hesap özeti"
          description="Tümü / şube / toptan / toptan TEO / şahıs veya tek müşteri için dönem satış, tahsilat ve bakiye."
          actions={
            <div className="flex flex-wrap gap-2">
              <Link href="/alacaklar" className={btnGhost}>
                Alacaklar
              </Link>
              <Link href="/tepsi" className={btnGhost}>
                Günlük satışlar
              </Link>
              <button
                type="button"
                className={btnGhost}
                onClick={() => window.print()}
                disabled={!data}
              >
                Yazdır / PDF
              </button>
            </div>
          }
        />

        <Panel className="mb-4">
          <form
            onSubmit={loadStatement}
            className="grid gap-3 md:grid-cols-2 lg:grid-cols-6"
          >
            <Field label="Kapsam">
              <select
                className={inputClass}
                value={scope}
                onChange={(e) => {
                  setScope(e.target.value as Scope);
                  setData(null);
                }}
              >
                <option value="all">Tümü</option>
                <option value="store">Şube</option>
                <option value="wholesale">Toptan</option>
                <option value="wholesale_teo">Toptan TEO</option>
                <option value="person">Şahıs</option>
                <option value="one">Tek müşteri</option>
              </select>
            </Field>
            {scope === "one" ? (
              <Field label="Müşteri">
                <select
                  className={inputClass}
                  value={partyId}
                  onChange={(e) => setPartyId(e.target.value)}
                  required
                >
                  <option value="">Seç</option>
                  {stores.length > 0 ? (
                    <optgroup label="Şubeler">
                      {stores.map((s) => (
                        <option key={s._id} value={s._id}>
                          {s.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  {wholesales.length > 0 ? (
                    <optgroup label="Toptan">
                      {wholesales.map((s) => (
                        <option key={s._id} value={s._id}>
                          {s.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  {wholesaleTeos.length > 0 ? (
                    <optgroup label="Toptan TEO">
                      {wholesaleTeos.map((s) => (
                        <option key={s._id} value={s._id}>
                          {s.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  {persons.length > 0 ? (
                    <optgroup label="Şahıs">
                      {persons.map((s) => (
                        <option key={s._id} value={s._id}>
                          {s.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
              </Field>
            ) : null}
            <Field label="Başlangıç">
              <input
                className={inputClass}
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                required
              />
            </Field>
            <Field label="Bitiş">
              <input
                className={inputClass}
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                required
              />
            </Field>
            <div className="flex items-end gap-2 lg:col-span-2">
              <button type="button" className={btnGhost} onClick={setThisMonth}>
                Bu ay
              </button>
              <button className={btnPrimary} type="submit" disabled={loading}>
                {loading ? "Yükleniyor…" : "Özeti getir"}
              </button>
            </div>
          </form>
          {error ? (
            <p className="mt-3 text-sm text-red-700">{error}</p>
          ) : null}
          {shareMsg ? (
            <p className="mt-3 text-sm text-(--accent)">{shareMsg}</p>
          ) : null}
        </Panel>
      </div>

      {data ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 print:hidden">
            <button
              type="button"
              className={btnPrimary}
              onClick={() => shareWhatsApp()}
            >
              WhatsApp’tan gönder
            </button>
            <button
              type="button"
              className={btnGhost}
              onClick={() => shareNative()}
            >
              Paylaş…
            </button>
            <button type="button" className={btnGhost} onClick={() => copyText()}>
              Metni kopyala
            </button>
          </div>

          <div className="mb-3 hidden items-end justify-between border-b-2 border-[#1d4e89] pb-2 print:flex">
            <div>
              <p className="text-[10px] font-medium tracking-[0.14em] text-[#1d4e89]">
                SMYRNI
              </p>
              <h1 className="text-lg leading-tight font-semibold">Hesap özeti</h1>
              <p className="text-xs text-[#5a6a60]">{data.scopeLabel}</p>
              <p className="text-xs text-[#5a6a60]">
                {formatDateTr(data.from)} – {formatDateTr(data.to)} · çıktı{" "}
                {new Date().toLocaleDateString("tr-TR")}
              </p>
            </div>
            {totals ? (
              <div className="text-right">
                <p className="text-[10px] tracking-wide text-[#5a6a60]">
                  KALAN BORÇ
                </p>
                <p className="text-lg font-semibold text-[#1f6b4a]">
                  {formatEur(totals.closing)}
                </p>
              </div>
            ) : null}
          </div>

          <div className="print:hidden">
            <h2 className="font-medium">{data.scopeLabel}</h2>
            <p className="text-sm text-(--muted)">
              {formatDateTr(data.from)} – {formatDateTr(data.to)} ·{" "}
              {data.statements.length} müşteri
            </p>
          </div>

          {totals && data.statements.length > 1 ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <SummaryCard
                label="Toplam açılış borç"
                value={totals.opening}
                tone="gold"
              />
              <SummaryCard
                label="Toplam ciro (brüt)"
                value={totals.sales}
                tone="green"
              />
              <SummaryCard
                label="Toplam tahsilat"
                value={totals.paid}
                tone="blue"
              />
              <SummaryCard
                label="Toplam kalan borç"
                value={totals.closing}
                emphasize
                tone="total"
              />
            </div>
          ) : null}
          {totals && totals.openingSales > 0.0001 ? (
            <p className="text-sm text-(--muted)">
              Dönem açılış alacağı (ciroya dahil değil):{" "}
              {formatEur(totals.openingSales)} — kar/zarar ile aynı ciro tanımı.
            </p>
          ) : null}

          {data.statements.length ? (
            <Panel className="overflow-x-auto print:border print:p-2">
              <h3 className="mb-2 rounded-md bg-[#1d4e89] px-3 py-2 text-sm font-semibold text-white">
                Aylık özet — müşteri listesi
              </h3>
              <p className="mb-3 text-xs text-(--muted)">
                Dönem: {formatDateTr(data.from)} – {formatDateTr(data.to)}
              </p>
              <table className="w-full min-w-140 text-left text-sm">
                <thead className="bg-[#e7f0f8] text-[#163a66]">
                  <tr>
                    <th className="px-2 py-1.5 font-medium">Müşteri</th>
                    <th className="px-2 py-1.5 font-medium">Tip</th>
                    <th className="px-2 py-1.5 text-right font-medium">Açılış</th>
                    <th className="px-2 py-1.5 text-right font-medium">
                      Ciro (brüt)
                    </th>
                    <th className="px-2 py-1.5 text-right font-medium">Tahsilat</th>
                    <th className="px-2 py-1.5 text-right font-medium">
                      Kalan borç
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.statements.map((st, i) => (
                    <tr
                      key={st.party.id}
                      className={`border-t border-(--line) ${i % 2 === 1 ? "print:bg-[#f4f8fb]" : ""}`}
                    >
                      <td className="py-2 font-medium">
                        {st.party.name}
                        {st.party.customerCode ? (
                          <span className="ml-1 text-xs font-normal text-(--muted)">
                            ({st.party.customerCode})
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2 text-(--muted)">
                        {st.party.typeLabel}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {formatEur(st.openingBalance)}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {formatEur(st.periodCiroTotal ?? st.periodSalesTotal)}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {formatEur(st.periodPaidTotal)}
                      </td>
                      <td className="py-2 text-right font-medium tabular-nums">
                        {formatEur(st.closingBalance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                {totals ? (
                  <tfoot>
                    <tr className="border-t-2 border-(--line) bg-[#1f6b4a] font-medium text-white">
                      <td className="py-2" colSpan={2}>
                        Toplam ({data.statements.length})
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {formatEur(totals.opening)}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {formatEur(totals.sales)}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {formatEur(totals.paid)}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {formatEur(totals.closing)}
                      </td>
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </Panel>
          ) : (
            <Panel>
              <p className="text-sm text-(--muted)">
                Bu kapsamda aktif müşteri yok.
              </p>
            </Panel>
          )}

          {data.statements.map((st, idx) => (
            <div
              key={st.party.id}
              className={
                idx < data.statements.length - 1
                  ? "space-y-4 break-after-page"
                  : "space-y-4"
              }
            >
              <StatementBlock statement={st} showTitle={data.statements.length > 1 || scope !== "one"} />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function StatementBlock({
  statement: data,
  showTitle,
}: {
  statement: Statement;
  showTitle: boolean;
}) {
  return (
    <>
      {showTitle ? (
        <div>
          <h2 className="rounded-md bg-[#1d4e89] px-3 py-2 font-medium text-white">
            {data.party.name}{" "}
            <span className="text-sm font-normal text-white/80">
              ({data.party.typeLabel})
              {data.party.customerCode
                ? ` · Kod ${data.party.customerCode}`
                : ""}
            </span>
          </h2>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard
          label="Açılış bakiyesi"
          value={data.openingBalance}
          tone="gold"
        />
        <SummaryCard
          label="Dönem ciro (brüt)"
          value={data.periodCiroTotal ?? data.periodSalesTotal}
          tone="green"
        />
        <SummaryCard label="Dönem tahsilat" value={data.periodPaidTotal} tone="blue" />
        <SummaryCard
          label="Kapanış (kalan borç)"
          value={data.closingBalance}
          emphasize
          tone="total"
        />
      </div>
      {data.periodOpeningSalesTotal > 0.0001 ? (
        <p className="text-sm text-(--muted)">
          Dönem açılış alacağı (ciroya dahil değil):{" "}
          {formatEur(data.periodOpeningSalesTotal)}
        </p>
      ) : null}

      <Panel className="overflow-x-auto print:border print:p-2">
        <h3 className="mb-2 rounded-md bg-[#1f6b4a] px-3 py-2 text-sm font-semibold text-white">
          Günlük özet
        </h3>
        <table className="w-full min-w-140 text-left text-sm">
          <thead className="bg-[#e7f3ec] text-[#143d2b]">
            <tr>
              <th className="pb-2">Tarih</th>
              <th className="pb-2">Alınan ürünler</th>
              <th className="pb-2">Satış (brüt)</th>
              <th className="pb-2">Tahsilat</th>
            </tr>
          </thead>
          <tbody>
            {data.daily.map((d, i) => (
              <tr
                key={d.dateKey}
                className={`border-t border-(--line) ${i % 2 === 1 ? "print:bg-[#f3faf6]" : ""}`}
              >
                <td className="py-2 align-top">{formatDateTr(d.dateKey)}</td>
                <td className="py-2 align-top text-(--muted)">
                  {d.sales.length
                    ? d.sales.map((s) => s.linesLabel).join(" · ")
                    : "—"}
                  {d.payments.length ? (
                    <div className="mt-1 text-xs">
                      Ödeme:{" "}
                      {d.payments
                        .map(
                          (p) => `${formatEur(p.amount)} (${p.methodLabel})`
                        )
                        .join(", ")}
                    </div>
                  ) : null}
                </td>
                <td className="py-2 align-top">
                  {d.salesTotal > 0 ? formatEur(d.salesTotal) : "—"}
                </td>
                <td className="py-2 align-top">
                  {d.paidTotal > 0 ? formatEur(d.paidTotal) : "—"}
                </td>
              </tr>
            ))}
            {!data.daily.length ? (
              <tr>
                <td colSpan={4} className="py-4 text-(--muted)">
                  Bu dönemde hareket yok.
                </td>
              </tr>
            ) : null}
          </tbody>
          <tfoot>
            <tr className="border-t border-(--line) font-medium">
              <td className="py-2" colSpan={2}>
                Dönem toplamı
              </td>
              <td className="py-2">{formatEur(data.periodCiroTotal ?? data.periodSalesTotal)}</td>
              <td className="py-2">{formatEur(data.periodPaidTotal)}</td>
            </tr>
            <tr className="border-t border-(--line) bg-[#1f6b4a] font-medium text-white">
              <td className="py-2" colSpan={3}>
                Kapanış bakiyesi (borç)
              </td>
              <td className="py-2">{formatEur(data.closingBalance)}</td>
            </tr>
          </tfoot>
        </table>
      </Panel>

      <Panel className="overflow-x-auto print:border print:p-2">
        <h3 className="mb-2 rounded-md bg-[#9a6412] px-3 py-2 text-sm font-semibold text-white">
          Satış detayı
        </h3>
        <table className="w-full min-w-140 text-left text-sm">
          <thead className="bg-[#fbf3df] text-[#5c3b08]">
            <tr>
              <th className="pb-2">Tarih</th>
              <th className="pb-2">Ürün</th>
              <th className="pb-2">Miktar</th>
              <th className="pb-2">Birim net</th>
              <th className="pb-2">Satır brüt</th>
              <th className="pb-2">Sevkiyat brüt</th>
            </tr>
          </thead>
          <tbody>
            {data.sales.flatMap((s) =>
              s.lines.map((l, i) => (
                <tr key={`${s.id}-${i}`} className="border-t border-(--line)">
                  <td className="py-2">
                    {i === 0 ? formatDateTr(s.date) : ""}
                  </td>
                  <td className="py-2">{l.productName}</td>
                  <td className="py-2">
                    {l.qty}
                    {l.unit ? ` ${l.unit}` : ""}
                  </td>
                  <td className="py-2">{formatEur(l.unitPrice)}</td>
                  <td className="py-2">{formatEur(l.lineTotal)}</td>
                  <td className="py-2">
                    {i === 0 ? formatEur(s.totalRevenue) : ""}
                  </td>
                </tr>
              ))
            )}
            {!data.sales.length ? (
              <tr>
                <td colSpan={6} className="py-4 text-(--muted)">
                  Satış yok.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Panel>

      <Panel className="overflow-x-auto print:border print:p-2">
        <h3 className="mb-2 rounded-md bg-[#1d4e89] px-3 py-2 text-sm font-semibold text-white">
          Tahsilatlar
        </h3>
        <table className="w-full text-left text-sm">
          <thead className="bg-[#e7f0f8] text-[#163a66]">
            <tr>
              <th className="pb-2">Tarih</th>
              <th className="pb-2">Tutar</th>
              <th className="pb-2">Yöntem</th>
              <th className="pb-2">Not</th>
            </tr>
          </thead>
          <tbody>
            {data.payments.map((p) => (
              <tr key={p.id} className="border-t border-(--line)">
                <td className="py-2">{formatDateTr(p.date)}</td>
                <td className="py-2 font-medium">{formatEur(p.amount)}</td>
                <td className="py-2">{p.methodLabel}</td>
                <td className="py-2 text-(--muted)">{p.note}</td>
              </tr>
            ))}
            {!data.payments.length ? (
              <tr>
                <td colSpan={4} className="py-4 text-(--muted)">
                  Tahsilat yok.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Panel>
    </>
  );
}

const CARD_TONE = {
  gold: { bar: "#9a6412", soft: "#fbf3df", ink: "#5c3b08" },
  green: { bar: "#1f6b4a", soft: "#e7f3ec", ink: "#143d2b" },
  blue: { bar: "#1d4e89", soft: "#e7f0f8", ink: "#163a66" },
  total: { bar: "#143d2b", soft: "#1f6b4a", ink: "#ffffff" },
} as const;

function SummaryCard({
  label,
  value,
  emphasize,
  tone,
}: {
  label: string;
  value: number;
  emphasize?: boolean;
  tone?: keyof typeof CARD_TONE;
}) {
  const colors = tone ? CARD_TONE[tone] : null;
  return (
    <div
      className={`rounded-lg border px-3 py-3 ${colors || emphasize ? "" : "border-(--line) bg-(--panel)"}`}
      style={
        colors
          ? {
              background: colors.soft,
              color: colors.ink,
              borderColor: colors.soft,
            }
          : emphasize
            ? { background: "#1f6b4a", color: "white", borderColor: "#1f6b4a" }
            : undefined
      }
    >
      {colors ? (
        <div
          className="mb-2 h-1 w-8 rounded-full"
          style={{ background: colors.bar }}
        />
      ) : null}
      <div className={`text-xs ${colors || emphasize ? "" : "text-(--muted)"}`}>
        {label}
      </div>
      <div className="mt-1 text-lg font-medium">{formatEur(value)}</div>
    </div>
  );
}
