"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  PageHeader,
  Panel,
  btnPrimary,
  btnGhost,
} from "@/components/ui/primitives";
import {
  formatEur,
  formatDateTr,
  todayInputValue,
  currentMonthInput,
  upperTr,
} from "@/lib/utils";
import { readJsonBody, jsonErrorMessage } from "@/lib/http";
import { BranchCiroPanel } from "./BranchCiroPanel";
import {
  ExpenseTable,
  PaymentTable,
  TransferTable,
  type ExpenseRow,
  type PaymentRow,
  type TransferRow,
} from "./BranchMonthLists";
import { SummaryCard } from "./SummaryCard";

type Party = { _id: string; name: string; type?: string; owned?: boolean };

type CiroRow = {
  _id: string;
  date: string;
  cashAmount: number;
  bankAmount: number;
  note?: string;
};

type BranchOzet = {
  partyId: string;
  name: string;
  label: string;
  remaining: number;
  devir: {
    total: number;
    paid: number;
    remaining: number;
    rows: {
      id: string;
      date: string;
      note: string;
      total: number;
      paid: number;
      remaining: number;
    }[];
  };
  ciro: {
    cash: number;
    bank: number;
    total: number;
    days: number;
    rows: CiroRow[];
  };
  transfer: {
    net: number;
    gross: number;
    count: number;
    rows: TransferRow[];
  };
  payments: { total: number; count: number; rows: PaymentRow[] };
  gider: {
    net: number;
    gross: number;
    paid: number;
    remaining: number;
    count: number;
    rows: ExpenseRow[];
    unlinkedRows: ExpenseRow[];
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
  const [month, setMonth] = useState(currentMonthInput());
  const [ozet, setOzet] = useState<BranchOzet | null>(null);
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
    [branches],
  );

  async function loadBranches() {
    const res = await fetch("/api/parties?type=store");
    const data = await readJsonBody<Party[]>(res);
    const owned = Array.isArray(data) ? data.filter((p) => p.owned) : [];
    setBranches(owned);
    if (!partyId && owned[0]) setPartyId(owned[0]._id);
  }

  async function loadOzet() {
    if (!partyId) {
      setOzet(null);
      return;
    }
    const qs = new URLSearchParams({ month, partyId });
    const res = await fetch(`/api/reports/sube-ozet?${qs}`);
    const data = await readJsonBody<BranchOzet>(res);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(data, "Rapor alınamadı"));
      setOzet(null);
      return;
    }
    setOzet(data);
  }

  useEffect(() => {
    loadBranches();
  }, []);

  useEffect(() => {
    loadOzet();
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
      const data = await readJsonBody(res);
      if (!res.ok) {
        setMsgError(true);
        setMsg(jsonErrorMessage(data, "Kaydedilemedi"));
        return;
      }
      setCash("");
      setBank("");
      setNote("");
      setMsg(
        `Ciro kaydedildi (şube K/Z) · ${formatEur(Number(cash || 0) + Number(bank || 0))} — kasa yok`,
      );
      loadOzet();
    } finally {
      setBusy(false);
    }
  }

  async function removeCiro(id: string) {
    if (!window.confirm("Ciro kaydı silinsin mi?")) return;
    const res = await fetch(`/api/branch-ciro/${id}`, { method: "DELETE" });
    if (!res.ok) {
      setMsgError(true);
      setMsg("Silinemedi");
      return;
    }
    loadOzet();
  }

  const ciros = ozet?.ciro.rows ?? [];
  const giderRows = [
    ...(ozet?.gider.rows ?? []),
    ...(ozet?.gider.unlinkedRows ?? []),
  ];

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Glyfada şube"
          description="Ciro, sevkiyat, tahsilat ve şube giderleri. Dükkân cirosu merkez kasaya yazılmaz; merkeze para gelince tahsilat girilir."
          actions={
            <div className="flex flex-wrap items-end gap-2">
              <button
                type="button"
                className={btnPrimary}
                onClick={() => window.print()}
                disabled={!ozet}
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

      {ozet ? (
        <div className="mb-4 hidden print:block">
          <div className="mb-3 flex items-end justify-between border-b-2 border-[#1f6b4a] pb-2">
            <div>
              <p className="text-[10px] font-medium tracking-[0.14em] text-[#1f6b4a]">
                SMYRNI
              </p>
              <h1 className="text-lg leading-tight font-semibold">
                Glyfada şube · {ozet.name}
              </h1>
              <p className="text-xs text-[#5a6a60] capitalize">
                {ozet.label || month} · çıktı{" "}
                {new Date().toLocaleDateString("tr-TR")}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] tracking-wide text-[#5a6a60]">
                ŞUBE K/Z
              </p>
              <p className="text-lg font-semibold text-[#1f6b4a]">
                {formatEur(ozet.sonuc)}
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
            Önce{" "}
            <Link href="/cari" className="underline">
              Cari
            </Link>
            ’de şube ekleyip <strong>Kendi şube (Smyrni)</strong> işaretleyin.
          </p>
        </Panel>
      ) : null}

      <BranchCiroPanel
        branchOptions={branchOptions}
        partyId={partyId}
        month={month}
        date={date}
        cash={cash}
        bank={bank}
        note={note}
        busy={busy}
        rows={ciros}
        onPartyId={setPartyId}
        onMonth={setMonth}
        onDate={setDate}
        onCash={setCash}
        onBank={setBank}
        onNote={setNote}
        onSubmit={submit}
        onRemove={removeCiro}
      />

      {ozet ? (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          <SummaryCard
            label="Ciro (brüt)"
            value={ozet.ciro.total}
            tone="green"
          />
          <SummaryCard
            label="Transfer (özel fiyat)"
            value={ozet.transfer.gross}
            tone="gold"
          />
          <SummaryCard
            label="Tahsilat"
            value={ozet.payments.total}
            tone="blue"
          />
          <SummaryCard label="Giderler" value={ozet.gider.gross} tone="rose" />
          <SummaryCard
            label="Devir kalan"
            value={ozet.devir?.remaining ?? 0}
            tone="gold"
          />
          <SummaryCard label="Açık alacak" value={ozet.remaining} tone="gold" />
          <SummaryCard label="Şube sonuç" value={ozet.sonuc} emphasize />
        </div>
      ) : null}

      {ozet?.devir?.rows.length ? (
        <Panel className="mb-4 print:border print:p-2">
          <SectionBand
            title="Devir tutarı"
            total={ozet.devir.remaining}
            bar="#9a6412"
          />
          <p className="mb-2 text-xs text-(--muted)">
            GLYFADA SUBE SATIN ALMA açılış borcu. Borçlarda durur; şube
            alacağına, şube K/Z ve şirket kar/zararına yazılmaz.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-120 text-left text-sm">
              <thead>
                <tr className="border-b border-(--line) bg-[#fbf3df] text-[#5c3b08]">
                  <th className="px-2 py-1.5">Tarih</th>
                  <th className="px-2 py-1.5">Not</th>
                  <th className="px-2 py-1.5 text-right">Devir</th>
                  <th className="px-2 py-1.5 text-right">Ödenen</th>
                  <th className="px-2 py-1.5 text-right">Kalan</th>
                </tr>
              </thead>
              <tbody>
                {ozet.devir.rows.map((r) => (
                  <tr key={r.id} className="border-b border-(--line)/60">
                    <td className="px-2 py-2">{formatDateTr(r.date)}</td>
                    <td className="px-2 py-2">{r.note}</td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {formatEur(r.total)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {formatEur(r.paid)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {formatEur(r.remaining)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : null}

      <Panel className="mb-4 print:border print:p-2">
        <SectionBand
          title="Sevkiyat / iç transfer"
          total={ozet?.transfer.gross ?? 0}
          bar="#9a6412"
        />
        <TransferTable rows={ozet?.transfer.rows ?? []} />
      </Panel>

      <Panel className="mb-4 print:border print:p-2">
        <SectionBand
          title="Tahsilat / ödemeler"
          total={ozet?.payments.total ?? 0}
          bar="#1f6b4a"
        />
        <PaymentTable rows={ozet?.payments.rows ?? []} />
      </Panel>

      <Panel className="mb-4 print:border print:p-2">
        <SectionBand
          title="Şube giderleri"
          total={ozet?.gider.gross ?? 0}
          bar="#6b3a4e"
        />
        <ExpenseTable rows={giderRows} />
      </Panel>

      <Panel className="print:border print:p-2">
        <SectionBand
          title={`Aylık şube K/Z ${ozet?.label ? `· ${ozet.label}` : ""}`}
          total={ozet?.sonuc ?? 0}
          bar="#1f6b4a"
        />
        {!ozet ? (
          <p className="text-sm text-(--muted)">Rapor yok</p>
        ) : (
          <div className="space-y-3 text-sm">
            <p className="inline-block rounded-md bg-[#e7f3ec] px-2 py-1 text-[#143d2b]">
              Şube · <span className="font-medium">{ozet.name}</span>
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
                        (nakit {formatEur(ozet.ciro.cash)} · banka{" "}
                        {formatEur(ozet.ciro.bank)})
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-[#1f6b4a]">
                      {formatEur(ozet.ciro.total)}
                    </td>
                  </tr>
                  <tr className="border-t border-(--line)">
                    <td className="px-2 py-2">
                      Transfer (özel fiyat)
                      <span className="ml-1 text-(--muted)">
                        · {ozet.transfer.count} sevkiyat
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-[#9a6412]">
                      −{formatEur(ozet.transfer.gross)}
                    </td>
                  </tr>
                  <tr className="border-t border-(--line)">
                    <td className="px-2 py-2">
                      Giderler
                      <span className="ml-1 text-(--muted)">
                        · {ozet.gider.count} kayıt
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-[#6b3a4e]">
                      −{formatEur(ozet.gider.gross)}
                    </td>
                  </tr>
                  <tr className="border-t border-(--line)">
                    <td className="px-2 py-2">
                      Tahsilat
                      <span className="ml-1 text-(--muted)">
                        · {ozet.payments.count} kayıt · merkez kasada
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-[#1f6b4a]">
                      +{formatEur(ozet.payments.total)}
                    </td>
                  </tr>
                  <tr className="border-t border-(--line) bg-(--accent-soft) font-semibold">
                    <td className="px-2 py-2.5">Sonuç</td>
                    <td
                      className={`px-2 py-2.5 text-right tabular-nums ${
                        ozet.sonuc < 0 ? "text-red-700" : ""
                      }`}
                    >
                      {formatEur(ozet.sonuc)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}

function SectionBand({
  title,
  total,
  bar,
}: {
  title: string;
  total: number;
  bar: string;
}) {
  return (
    <div
      className="mb-2 flex items-center justify-between rounded-md px-3 py-2 text-sm text-white"
      style={{ background: bar }}
    >
      <h3 className="font-semibold tracking-wide">{upperTr(title)}</h3>
      <span className="font-semibold tabular-nums">{formatEur(total)}</span>
    </div>
  );
}
