"use client";

import { useEffect, useState } from "react";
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
  formatDateTr,
  currentMonthInput,
  todayInputValue,
  dateInputToIso,
} from "@/lib/utils";
import { useRegisterShare } from "@/components/share/ShareContext";
import { expectJson, readJsonBody, jsonErrorMessage } from "@/lib/http";

type KasaRow = {
  id: string;
  date: string;
  note: string;
  direction: "pay" | "receive";
  method: "cash" | "bank";
  amount: number;
  gelirNakit: number;
  gelirBanka: number;
  giderNakit: number;
  giderBanka: number;
};

type KasaPayload = {
  month: string;
  label: string;
  rows: KasaRow[];
  totals: {
    gelirNakit: number;
    gelirBanka: number;
    giderNakit: number;
    giderBanka: number;
    gelirToplam: number;
    giderToplam: number;
    netNakit: number;
    netBanka: number;
    net: number;
  };
};

export default function KasaPage() {
  const [month, setMonth] = useState(currentMonthInput());
  const [data, setData] = useState<KasaPayload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const [direction, setDirection] = useState<"receive" | "pay">("receive");
  const [method, setMethod] = useState<"cash" | "bank">("cash");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayInputValue());
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  const [msgError, setMsgError] = useState(false);

  async function load(m = month) {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/kasa?month=${encodeURIComponent(m)}`);
      const json = await expectJson<KasaPayload>(res, "Yüklenemedi");
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Hata");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(month);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  useRegisterShare(
    data
      ? {
          title: `Smyrni — Kasa (${data.label})`,
          text: [
            `*Smyrni — Kasa*`,
            data.label,
            "",
            `Gelir: ${formatEur(data.totals.gelirToplam)} (nakit ${formatEur(data.totals.gelirNakit)} / banka ${formatEur(data.totals.gelirBanka)})`,
            `Gider: ${formatEur(data.totals.giderToplam)} (nakit ${formatEur(data.totals.giderNakit)} / banka ${formatEur(data.totals.giderBanka)})`,
            `*Net: ${formatEur(data.totals.net)}*`,
          ].join("\n"),
        }
      : null
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(amount);
    if (!(n > 0)) {
      setMsgError(true);
      setMsg("Tutar zorunlu");
      return;
    }
    const res = await fetch("/api/kasa", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        direction,
        method,
        amount: n,
        date: dateInputToIso(date),
        note: note.trim(),
      }),
    });
    const json = await readJsonBody(res);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(json, "Kaydedilemedi"));
      return;
    }
    setAmount("");
    setNote("");
    setMsgError(false);
    setMsg(direction === "receive" ? "Gelir kaydedildi" : "Gider kaydedildi");
    load();
  }

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Kasa"
          description="Gelir ve giderler — nakit / banka. Alım ve sabit gider ödemeleri otomatik düşer."
          actions={
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Ay">
                <input
                  className={`${inputClass} w-44`}
                  type="month"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                />
              </Field>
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
      </div>

      <div className="mb-4 hidden print:block">
        <h1 className="text-xl font-semibold">Symrni — Kasa</h1>
        <p className="mt-1 text-sm capitalize">{data?.label}</p>
      </div>

      {msg ? (
        <p
          className={`mb-3 text-sm print:hidden ${msgError ? "text-red-700" : "text-(--accent)"}`}
        >
          {msg}
        </p>
      ) : null}
      {error ? (
        <p className="mb-3 text-sm text-red-700 print:hidden">{error}</p>
      ) : null}
      {loading && !data ? (
        <p className="text-sm text-(--muted) print:hidden">Yükleniyor…</p>
      ) : null}

      <Panel className="mb-4 print:hidden">
        <h3 className="mb-3 font-medium">Manuel kasa hareketi</h3>
        <form
          onSubmit={submit}
          className="grid gap-3 md:grid-cols-2 lg:grid-cols-5"
        >
          <Field label="Tür">
            <select
              className={inputClass}
              value={direction}
              onChange={(e) =>
                setDirection(e.target.value as "receive" | "pay")
              }
            >
              <option value="receive">Gelir</option>
              <option value="pay">Gider</option>
            </select>
          </Field>
          <Field label="Yöntem">
            <select
              className={inputClass}
              value={method}
              onChange={(e) => setMethod(e.target.value as "cash" | "bank")}
            >
              <option value="cash">Nakit</option>
              <option value="bank">Banka</option>
            </select>
          </Field>
          <Field label="Tarih">
            <input
              className={inputClass}
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </Field>
          <Field label="Tutar (EUR)">
            <input
              className={inputClass}
              type="number"
              step="any"
              min="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </Field>
          <Field label="Açıklama">
            <input
              className={inputClass}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="örn. Şube tahsilat"
            />
          </Field>
          <div className="flex items-end lg:col-span-5">
            <button className={btnPrimary} type="submit">
              Kaydet
            </button>
          </div>
        </form>
      </Panel>

      {data ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Summary
              label="Gelir — nakit"
              value={data.totals.gelirNakit}
            />
            <Summary
              label="Gelir — banka"
              value={data.totals.gelirBanka}
            />
            <Summary
              label="Gider — nakit"
              value={data.totals.giderNakit}
            />
            <Summary
              label="Gider — banka"
              value={data.totals.giderBanka}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Summary label="Net nakit" value={data.totals.netNakit} />
            <Summary label="Net banka" value={data.totals.netBanka} />
            <Summary label="Net toplam" value={data.totals.net} emphasize />
          </div>

          <Panel className="overflow-x-auto print:border print:p-2">
            <h3 className="mb-2 text-sm font-medium capitalize">
              Hareketler — {data.label}
            </h3>
            <table className="w-full min-w-180 text-left text-sm">
              <thead className="text-(--muted)">
                <tr>
                  <th className="pb-2 font-medium">Tarih</th>
                  <th className="pb-2 font-medium">Açıklama</th>
                  <th className="pb-2 font-medium">Gelir nakit</th>
                  <th className="pb-2 font-medium">Gelir banka</th>
                  <th className="pb-2 font-medium">Gider nakit</th>
                  <th className="pb-2 font-medium">Gider banka</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className="border-t border-(--line)">
                    <td className="py-2 whitespace-nowrap">
                      {formatDateTr(r.date)}
                    </td>
                    <td className="py-2">{r.note}</td>
                    <td className="py-2">
                      {r.gelirNakit ? formatEur(r.gelirNakit) : "—"}
                    </td>
                    <td className="py-2">
                      {r.gelirBanka ? formatEur(r.gelirBanka) : "—"}
                    </td>
                    <td className="py-2">
                      {r.giderNakit ? formatEur(r.giderNakit) : "—"}
                    </td>
                    <td className="py-2">
                      {r.giderBanka ? formatEur(r.giderBanka) : "—"}
                    </td>
                  </tr>
                ))}
                {!data.rows.length ? (
                  <tr>
                    <td colSpan={6} className="py-4 text-(--muted)">
                      Bu ay kasa hareketi yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
              {data.rows.length ? (
                <tfoot>
                  <tr className="border-t border-(--line) font-medium">
                    <td className="py-2" colSpan={2}>
                      Toplam
                    </td>
                    <td className="py-2">
                      {formatEur(data.totals.gelirNakit)}
                    </td>
                    <td className="py-2">
                      {formatEur(data.totals.gelirBanka)}
                    </td>
                    <td className="py-2">
                      {formatEur(data.totals.giderNakit)}
                    </td>
                    <td className="py-2">
                      {formatEur(data.totals.giderBanka)}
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

function Summary({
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
      <div className="mt-1 text-lg font-medium">{formatEur(value)}</div>
    </div>
  );
}
