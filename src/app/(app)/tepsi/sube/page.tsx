"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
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
  todayInputValue,
  currentMonthInput,
  formatDateTr,
} from "@/lib/utils";
import { readJsonBody, jsonErrorMessage } from "@/lib/http";
import { SearchableSelect } from "@/components/ui/SearchableSelect";

type Party = { _id: string; name: string; type?: string; owned?: boolean };

type CiroRow = {
  _id: string;
  date: string;
  cashAmount: number;
  bankAmount: number;
  note?: string;
  partyId?: { _id?: string; name?: string } | string;
};

type BranchReport = {
  partyId: string;
  name: string;
  ciro: { cash: number; bank: number; total: number; days: number };
  transfer: { net: number; gross: number; count: number };
  gider: {
    net: number;
    gross: number;
    count: number;
    rows: {
      _id: string;
      category: string;
      description?: string;
      net: number;
      gross: number;
    }[];
  };
  sonuc: number;
};

export default function SubeCiroPage() {
  const [branches, setBranches] = useState<Party[]>([]);
  const [partyId, setPartyId] = useState("");
  const [date, setDate] = useState(todayInputValue());
  const [cash, setCash] = useState("");
  const [bank, setBank] = useState("");
  const [note, setNote] = useState("");
  const [ciros, setCiros] = useState<CiroRow[]>([]);
  const [month, setMonth] = useState(currentMonthInput());
  const [report, setReport] = useState<BranchReport[]>([]);
  const [reportLabel, setReportLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [msgError, setMsgError] = useState(false);

  const branchOptions = useMemo(
    () =>
      branches.map((b) => ({
        value: b._id,
        label: b.name,
        keywords: `şube ${b.name}`,
      })),
    [branches]
  );

  async function loadBranches() {
    const res = await fetch("/api/parties?type=store");
    const data = await readJsonBody<Party[]>(res);
    const owned = Array.isArray(data) ? data.filter((p) => p.owned) : [];
    setBranches(owned);
    if (!partyId && owned[0]) setPartyId(owned[0]._id);
  }

  async function loadCiros(pid: string) {
    if (!pid) {
      setCiros([]);
      return;
    }
    const res = await fetch(
      `/api/branch-ciro?partyId=${encodeURIComponent(pid)}&month=${encodeURIComponent(month)}`
    );
    const data = await readJsonBody(res);
    setCiros(Array.isArray(data) ? data : []);
  }

  async function loadReport() {
    const qs = new URLSearchParams({ month });
    if (partyId) qs.set("partyId", partyId);
    const res = await fetch(`/api/reports/sube-kar-zarar?${qs}`);
    const data = await readJsonBody<{
      label?: string;
      branches?: BranchReport[];
    }>(res);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(data, "Rapor alınamadı"));
      return;
    }
    setReportLabel(data?.label ?? "");
    setReport(Array.isArray(data?.branches) ? data!.branches! : []);
  }

  useEffect(() => {
    loadBranches();
  }, []);

  useEffect(() => {
    if (partyId) loadCiros(partyId);
    loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partyId, month]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!partyId) {
      setMsgError(true);
      setMsg("Şube seçin");
      return;
    }
    setBusy(true);
    setMsg("");
    setMsgError(false);
    try {
      const res = await fetch("/api/branch-ciro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          partyId,
          date,
          cashAmount: Number(cash || 0),
          bankAmount: Number(bank || 0),
          note,
        }),
      });
      const data = await readJsonBody<{
        appliedToDebts?: number;
        creditAdded?: number;
      }>(res);
      if (!res.ok) {
        setMsgError(true);
        setMsg(jsonErrorMessage(data, "Kaydedilemedi"));
        return;
      }
      setCash("");
      setBank("");
      setNote("");
      const applied = data?.appliedToDebts ?? 0;
      const credit = data?.creditAdded ?? 0;
      setMsg(
        `Ciro kaydedildi · kasa +${formatEur((Number(cash || 0) + Number(bank || 0)) || 0)}` +
          (applied > 0.0001 ? ` · alacak −${formatEur(applied)}` : "") +
          (credit > 0.0001 ? ` · avans +${formatEur(credit)}` : "")
      );
      loadCiros(partyId);
      loadReport();
    } finally {
      setBusy(false);
    }
  }

  async function removeCiro(id: string) {
    if (!window.confirm("Ciro kaydı ve kasa hareketleri silinsin mi?")) return;
    const res = await fetch(`/api/branch-ciro/${id}`, { method: "DELETE" });
    if (!res.ok) {
      setMsgError(true);
      setMsg("Silinemedi");
      return;
    }
    loadCiros(partyId);
    loadReport();
  }

  const selectedReport = report.find((r) => r.partyId === partyId) ?? report[0];

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Kendi şube"
          description="Dükkân cirosu kasaya girer ve tepsi transfer alacağını otomatik düşer. Aylık şube K/Z aşağıda."
          actions={
            <div className="flex flex-wrap items-end gap-2">
              <button
                type="button"
                className={btnPrimary}
                onClick={() => window.print()}
                disabled={!selectedReport}
              >
                Yazdır / PDF
              </button>
              <Link href="/tepsi" className={btnGhost}>
                ← Tepsi
              </Link>
            </div>
          }
        />
      </div>

      {selectedReport ? (
        <div className="mb-4 hidden print:block">
          <div className="mb-3 flex items-end justify-between border-b-2 border-[#1f6b4a] pb-2">
            <div>
              <p className="text-[10px] font-medium tracking-[0.14em] text-[#1f6b4a]">
                SMYRNI
              </p>
              <h1 className="text-lg leading-tight font-semibold">
                Kendi şube · {selectedReport.name}
              </h1>
              <p className="text-xs text-[#5a6a60] capitalize">
                {reportLabel || month} · çıktı{" "}
                {new Date().toLocaleDateString("tr-TR")}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] tracking-wide text-[#5a6a60]">
                ŞUBE K/Z
              </p>
              <p className="text-lg font-semibold text-[#1f6b4a]">
                {formatEur(selectedReport.sonuc)}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {msg ? (
        <p
          className={`mb-3 text-sm print:hidden ${msgError ? "text-red-700" : "text-(--accent)"}`}
        >
          {msg}
        </p>
      ) : null}

      {!branches.length ? (
        <Panel className="mb-4 print:hidden">
          <p className="text-sm text-(--muted)">
            Önce <Link href="/cari" className="underline">Cari</Link>’de şube
            ekleyip <strong>Kendi şube (Smyrni)</strong> işaretleyin.
          </p>
        </Panel>
      ) : null}

      <Panel className="mb-4 print:border print:p-2">
        <div className="mb-3 grid gap-3 md:grid-cols-3 print:hidden">
          <Field label="Şube">
            <SearchableSelect
              value={partyId}
              onChange={setPartyId}
              options={branchOptions}
              placeholder="Kendi şube"
            />
          </Field>
          <Field label="Ay (rapor / liste)">
            <input
              className={inputClass}
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          </Field>
        </div>

        <h3 className="mb-2 rounded-md bg-[#1d4e89] px-3 py-1.5 text-sm font-semibold text-white">
          Günlük ciro
        </h3>
        <form
          onSubmit={submit}
          className="mb-4 grid gap-3 md:grid-cols-2 lg:grid-cols-5 print:hidden"
        >
          <Field label="Tarih">
            <input
              className={inputClass}
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </Field>
          <Field label="Nakit">
            <input
              className={inputClass}
              type="number"
              step="any"
              min="0"
              value={cash}
              onChange={(e) => setCash(e.target.value)}
            />
          </Field>
          <Field label="Banka">
            <input
              className={inputClass}
              type="number"
              step="any"
              min="0"
              value={bank}
              onChange={(e) => setBank(e.target.value)}
            />
          </Field>
          <Field label="Not">
            <input
              className={inputClass}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          <div className="flex items-end">
            <button className={btnPrimary} type="submit" disabled={busy}>
              Kaydet
            </button>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-(--line) bg-[#e7f0f8] text-[#163a66]">
                <th className="px-2 py-1.5">Tarih</th>
                <th className="px-2 py-1.5">Nakit</th>
                <th className="px-2 py-1.5">Banka</th>
                <th className="px-2 py-1.5">Toplam</th>
                <th className="px-2 py-1.5 print:hidden" />
              </tr>
            </thead>
            <tbody>
              {ciros.map((c) => (
                <tr key={c._id} className="border-b border-(--line)/60">
                  <td className="px-2 py-2">{formatDateTr(c.date)}</td>
                  <td className="px-2 py-2 tabular-nums text-[#1d4e89]">
                    {formatEur(c.cashAmount)}
                  </td>
                  <td className="px-2 py-2 tabular-nums text-[#1f6b4a]">
                    {formatEur(c.bankAmount)}
                  </td>
                  <td className="px-2 py-2 font-medium tabular-nums">
                    {formatEur(
                      (c.cashAmount ?? 0) + (c.bankAmount ?? 0)
                    )}
                  </td>
                  <td className="px-2 py-2 text-right print:hidden">
                    <button
                      type="button"
                      className={btnGhost}
                      onClick={() => removeCiro(c._id)}
                    >
                      Sil
                    </button>
                  </td>
                </tr>
              ))}
              {!ciros.length ? (
                <tr>
                  <td colSpan={5} className="px-2 py-3 text-(--muted)">
                    Bu ay ciro yok
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </Panel>

      {selectedReport ? (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SummaryCard
            label="Ciro (brüt)"
            value={selectedReport.ciro.total}
            tone="green"
          />
          <SummaryCard
            label="Transfer (özel fiyat)"
            value={selectedReport.transfer.gross}
            tone="gold"
          />
          <SummaryCard
            label="Giderler"
            value={selectedReport.gider.gross}
            tone="rose"
          />
          <SummaryCard
            label="Şube sonuç"
            value={selectedReport.sonuc}
            emphasize
          />
        </div>
      ) : null}

      <Panel className="print:border print:p-2">
        <h3 className="mb-2 rounded-md bg-[#1f6b4a] px-3 py-1.5 text-sm font-semibold text-white">
          Aylık şube K/Z {reportLabel ? `· ${reportLabel}` : ""}
        </h3>
        {!selectedReport ? (
          <p className="text-sm text-(--muted)">Rapor yok</p>
        ) : (
          <div className="space-y-3 text-sm">
            <p className="inline-block rounded-md bg-[#e7f3ec] px-2 py-1 text-[#143d2b]">
              Şube · <span className="font-medium">{selectedReport.name}</span>
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-80 text-left text-sm">
                <thead>
                  <tr className="border-b border-(--line) bg-[#e7f3ec] text-[#143d2b]">
                    <th className="px-2 py-1.5">Kalem</th>
                    <th className="px-2 py-1.5 text-right">Tutar</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t border-(--line)">
                    <td className="px-2 py-2">
                      Ciro
                      <span className="ml-1 text-(--muted)">
                        (nakit {formatEur(selectedReport.ciro.cash)} · banka{" "}
                        {formatEur(selectedReport.ciro.bank)})
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-[#1f6b4a]">
                      {formatEur(selectedReport.ciro.total)}
                    </td>
                  </tr>
                  <tr className="border-t border-(--line)">
                    <td className="px-2 py-2">
                      Transfer (özel fiyat)
                      <span className="ml-1 text-(--muted)">
                        · {selectedReport.transfer.count} sevkiyat
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-[#9a6412]">
                      −{formatEur(selectedReport.transfer.gross)}
                    </td>
                  </tr>
                  <tr className="border-t border-(--line)">
                    <td className="px-2 py-2">
                      Giderler
                      <span className="ml-1 text-(--muted)">
                        · {selectedReport.gider.count} kayıt
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-[#6b3a4e]">
                      −{formatEur(selectedReport.gider.gross)}
                    </td>
                  </tr>
                  <tr className="border-t border-(--line) bg-(--accent-soft) font-semibold">
                    <td className="px-2 py-2.5">Sonuç</td>
                    <td
                      className={`px-2 py-2.5 text-right tabular-nums ${
                        selectedReport.sonuc < 0 ? "text-red-700" : ""
                      }`}
                    >
                      {formatEur(selectedReport.sonuc)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            {selectedReport.gider.rows.length ? (
              <div>
                <h4 className="mb-2 rounded-md bg-[#6b3a4e] px-3 py-1.5 text-sm font-semibold text-white">
                  Gider detay
                </h4>
                <ul className="space-y-1 text-(--muted)">
                  {selectedReport.gider.rows.map((r) => (
                    <li
                      key={r._id}
                      className="flex justify-between gap-3 border-b border-(--line)/50 py-1"
                    >
                      <span>
                        {r.category}
                        {r.description ? ` · ${r.description}` : ""}
                      </span>
                      <span className="tabular-nums text-[#6b3a4e]">
                        {formatEur(r.gross)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </Panel>
    </div>
  );
}

const CARD_TONE = {
  green: { bar: "#1f6b4a", soft: "#e7f3ec", ink: "#143d2b" },
  gold: { bar: "#9a6412", soft: "#fbf3df", ink: "#5c3b08" },
  rose: { bar: "#6b3a4e", soft: "#f7eef2", ink: "#6b3a4e" },
  blue: { bar: "#1d4e89", soft: "#e7f0f8", ink: "#163a66" },
  total: { bar: "#143d2b", soft: "#1f6b4a", ink: "#ffffff" },
} as const;

function SummaryCard({
  label,
  value,
  emphasize,
  tone = "blue",
}: {
  label: string;
  value: number;
  emphasize?: boolean;
  tone?: keyof typeof CARD_TONE;
}) {
  const colors = CARD_TONE[emphasize ? "total" : tone];
  return (
    <div
      className="rounded-lg border border-black px-3 py-3"
      style={{
        background: colors.soft,
        color: colors.ink,
      }}
    >
      <div
        className="mb-1 h-1 w-8 rounded-full"
        style={{ background: colors.bar }}
      />
      <div className="text-xs">{label}</div>
      <div
        className={`mt-1 text-lg font-medium tabular-nums ${
          emphasize && value < 0 ? "text-red-200" : ""
        }`}
      >
        {formatEur(value)}
      </div>
    </div>
  );
}
