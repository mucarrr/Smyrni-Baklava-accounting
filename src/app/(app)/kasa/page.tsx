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
  toDateInputValue,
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
  isOpening?: boolean;
  manual?: boolean;
  rawNote?: string;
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
    baslangicNakit: number;
    baslangicBanka: number;
    acilisNakit: number;
    acilisBanka: number;
    kapanisNakit: number;
    kapanisBanka: number;
    kapanis: number;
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
  const [busy, setBusy] = useState(false);

  const [openDate, setOpenDate] = useState(todayInputValue());
  const [openCash, setOpenCash] = useState("");
  const [openBank, setOpenBank] = useState("");
  const [openNote, setOpenNote] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDirection, setEditDirection] = useState<"receive" | "pay">("pay");
  const [editMethod, setEditMethod] = useState<"cash" | "bank">("bank");
  const [editAmount, setEditAmount] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editNote, setEditNote] = useState("");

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
            `Başlangıç nakit: ${formatEur(data.totals.baslangicNakit ?? 0)}`,
            `Başlangıç banka: ${formatEur(data.totals.baslangicBanka ?? 0)}`,
            `Gelir: ${formatEur(data.totals.gelirToplam)} (nakit ${formatEur(data.totals.gelirNakit)} / banka ${formatEur(data.totals.gelirBanka)})`,
            `Gider: ${formatEur(data.totals.giderToplam)} (nakit ${formatEur(data.totals.giderNakit)} / banka ${formatEur(data.totals.giderBanka)})`,
            `*Kapanış: ${formatEur(data.totals.kapanis ?? data.totals.net)}* (nakit ${formatEur(data.totals.kapanisNakit ?? 0)} / banka ${formatEur(data.totals.kapanisBanka ?? 0)})`,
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
    setBusy(true);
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
    setBusy(false);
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

  async function submitOpening(e: React.FormEvent) {
    e.preventDefault();
    const cash = Math.max(0, Number(openCash) || 0);
    const bank = Math.max(0, Number(openBank) || 0);
    if (!(cash > 0) && !(bank > 0)) {
      setMsgError(true);
      setMsg("Nakit veya banka tutarı gir");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/kasa/opening", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: dateInputToIso(openDate),
        cashAmount: cash > 0 ? cash : undefined,
        bankAmount: bank > 0 ? bank : undefined,
        note: openNote.trim() || undefined,
      }),
    });
    const json = await readJsonBody(res);
    setBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(json, "Açılış kaydedilemedi"));
      return;
    }
    setOpenCash("");
    setOpenBank("");
    setOpenNote("");
    setMsgError(false);
    setMsg(
      `Açılış bakiyesi kaydedildi${cash > 0 ? ` · nakit ${formatEur(cash)}` : ""}${bank > 0 ? ` · banka ${formatEur(bank)}` : ""}`
    );
    load();
  }

  function startEdit(row: KasaRow) {
    setEditingId(row.id);
    setEditDirection(row.direction);
    setEditMethod(row.method);
    setEditAmount(String(row.amount));
    setEditDate(toDateInputValue(row.date));
    setEditNote(row.rawNote || "");
    setMsg("");
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingId) return;
    const n = Number(editAmount);
    if (!(n > 0)) {
      setMsgError(true);
      setMsg("Tutar zorunlu");
      return;
    }
    setBusy(true);
    const res = await fetch(`/api/kasa/${editingId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        direction: editDirection,
        method: editMethod,
        amount: n,
        date: dateInputToIso(editDate),
        note: editNote.trim(),
      }),
    });
    const json = await readJsonBody(res);
    setBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(json, "Güncellenemedi"));
      return;
    }
    setEditingId(null);
    setMsgError(false);
    setMsg("Kasa hareketi güncellendi");
    load();
  }

  async function removeManual(row: KasaRow) {
    if (!row.manual) return;
    if (!window.confirm(`${row.note} silinsin mi?`)) return;
    setBusy(true);
    const res = await fetch(`/api/kasa/${row.id}`, { method: "DELETE" });
    const json = await readJsonBody(res);
    setBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(json, "Silinemedi"));
      return;
    }
    if (editingId === row.id) setEditingId(null);
    setMsgError(false);
    setMsg("Kasa hareketi silindi");
    load();
  }

  async function removeOpening(row: KasaRow) {
    if (!row.isOpening) return;
    if (!window.confirm(`${row.note} silinsin mi?`)) return;
    setBusy(true);
    const res = await fetch(`/api/kasa/opening/${row.id}`, {
      method: "DELETE",
    });
    const json = await readJsonBody(res);
    setBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(json, "Silinemedi"));
      return;
    }
    setMsgError(false);
    setMsg("Açılış bakiyesi silindi");
    load();
  }

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Kasa"
          description="Gelir / gider — nakit ve banka ayrı. Açılış bakiyesi sisteme giriş için; ay başı/sonu bakiye otomatik."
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

      <div className="mb-3 hidden items-end justify-between border-b-2 border-[#1d4e89] pb-2 print:flex">
        <div>
          <p className="text-[10px] font-medium tracking-[0.14em] text-[#1d4e89]">
            SMYRNI
          </p>
          <h1 className="text-lg leading-tight font-semibold">Kasa</h1>
          <p className="text-xs text-[#5a6a60] capitalize">{data?.label}</p>
        </div>
        {data ? (
          <p className="text-sm font-semibold text-[#1f6b4a]">
            Kapanış {formatEur(data.totals.kapanis ?? data.totals.net)}
          </p>
        ) : null}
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
        <h3 className="mb-1 font-medium">Açılış bakiyesi</h3>
        <p className="mb-3 text-sm text-(--muted)">
          Sisteme geçişteki nakit ve banka bakiyeleri — gelir sayılmaz, bakiyeye
          girer.
        </p>
        <form
          onSubmit={submitOpening}
          className="grid gap-3 md:grid-cols-2 lg:grid-cols-5"
        >
          <Field label="Tarih">
            <input
              className={inputClass}
              type="date"
              value={openDate}
              onChange={(e) => setOpenDate(e.target.value)}
              required
            />
          </Field>
          <Field label="Nakit (EUR)">
            <input
              className={inputClass}
              type="number"
              step="any"
              min="0"
              value={openCash}
              onChange={(e) => setOpenCash(e.target.value)}
              placeholder="0"
            />
          </Field>
          <Field label="Banka (EUR)">
            <input
              className={inputClass}
              type="number"
              step="any"
              min="0"
              value={openBank}
              onChange={(e) => setOpenBank(e.target.value)}
              placeholder="0"
            />
          </Field>
          <Field label="Not">
            <input
              className={inputClass}
              value={openNote}
              onChange={(e) => setOpenNote(e.target.value)}
              placeholder="Opsiyonel"
            />
          </Field>
          <div className="flex items-end">
            <button className={btnPrimary} type="submit" disabled={busy}>
              {busy ? "Kaydediliyor…" : "Açılış kaydet"}
            </button>
          </div>
        </form>
      </Panel>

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
            <button className={btnPrimary} type="submit" disabled={busy}>
              Kaydet
            </button>
          </div>
        </form>
      </Panel>

      {data ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Summary
              label="Ay başı — nakit"
              value={data.totals.baslangicNakit ?? 0}
              tone="gold"
            />
            <Summary
              label="Ay başı — banka"
              value={data.totals.baslangicBanka ?? 0}
              tone="gold"
            />
            <Summary
              label="Kapanış — nakit"
              value={data.totals.kapanisNakit ?? 0}
              tone="total"
            />
            <Summary
              label="Kapanış — banka"
              value={data.totals.kapanisBanka ?? 0}
              tone="total"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Summary
              label="Gelir — nakit"
              value={data.totals.gelirNakit}
              tone="green"
            />
            <Summary
              label="Gelir — banka"
              value={data.totals.gelirBanka}
              tone="green"
            />
            <Summary
              label="Gider — nakit"
              value={data.totals.giderNakit}
              tone="rose"
            />
            <Summary
              label="Gider — banka"
              value={data.totals.giderBanka}
              tone="rose"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Summary
              label="Kapanış toplam"
              value={data.totals.kapanis ?? data.totals.net}
              tone="total"
            />
          </div>

          <Panel className="overflow-x-auto print:border print:p-2">
            <h3 className="mb-2 rounded-md bg-[#1d4e89] px-3 py-2 text-sm font-semibold text-white capitalize">
              Hareketler — {data.label}
            </h3>
            <table className="w-full min-w-180 text-left text-sm">
              <thead>
                <tr>
                  <th className="bg-[#e7f0f8] px-2 py-1.5 font-medium text-[#163a66]">
                    Tarih
                  </th>
                  <th className="bg-[#e7f0f8] px-2 py-1.5 font-medium text-[#163a66]">
                    Açıklama
                  </th>
                  <th className="bg-[#e7f3ec] px-2 py-1.5 font-medium text-[#143d2b]">
                    Gelir nakit
                  </th>
                  <th className="bg-[#e7f3ec] px-2 py-1.5 font-medium text-[#143d2b]">
                    Gelir banka
                  </th>
                  <th className="bg-[#f7eef2] px-2 py-1.5 font-medium text-[#6b3a4e]">
                    Gider nakit
                  </th>
                  <th className="bg-[#f7eef2] px-2 py-1.5 font-medium text-[#6b3a4e]">
                    Gider banka
                  </th>
                  <th className="w-36 bg-[#e7f0f8] px-2 py-1.5 print:hidden" />
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r, i) =>
                  editingId === r.id ? (
                    <tr key={r.id} className="border-t border-(--line)">
                      <td className="py-2" colSpan={7}>
                        <form
                          onSubmit={saveEdit}
                          className="grid gap-2 md:grid-cols-6"
                        >
                          <select
                            className={inputClass}
                            value={editDirection}
                            onChange={(e) =>
                              setEditDirection(
                                e.target.value as "receive" | "pay"
                              )
                            }
                          >
                            <option value="receive">Gelir</option>
                            <option value="pay">Gider</option>
                          </select>
                          <select
                            className={inputClass}
                            value={editMethod}
                            onChange={(e) =>
                              setEditMethod(e.target.value as "cash" | "bank")
                            }
                          >
                            <option value="cash">Nakit</option>
                            <option value="bank">Banka</option>
                          </select>
                          <input
                            className={inputClass}
                            type="date"
                            value={editDate}
                            onChange={(e) => setEditDate(e.target.value)}
                            required
                          />
                          <input
                            className={inputClass}
                            type="number"
                            step="any"
                            min="0"
                            value={editAmount}
                            onChange={(e) => setEditAmount(e.target.value)}
                            required
                          />
                          <input
                            className={inputClass}
                            value={editNote}
                            onChange={(e) => setEditNote(e.target.value)}
                            placeholder="Açıklama"
                          />
                          <div className="flex gap-1">
                            <button
                              className={`${btnPrimary} px-2 py-1 text-xs`}
                              type="submit"
                              disabled={busy}
                            >
                              Kaydet
                            </button>
                            <button
                              type="button"
                              className={`${btnGhost} px-2 py-1 text-xs`}
                              disabled={busy}
                              onClick={() => setEditingId(null)}
                            >
                              İptal
                            </button>
                          </div>
                        </form>
                      </td>
                    </tr>
                  ) : (
                    <tr
                      key={r.id}
                      className={`border-t border-(--line) ${i % 2 === 1 ? "bg-[#f4f8fb]" : ""}`}
                    >
                      <td className="py-2 whitespace-nowrap">
                        {formatDateTr(r.date)}
                      </td>
                      <td className="py-2">
                        {r.note}
                        {r.isOpening ? (
                          <span className="ml-1 text-xs text-(--muted)">
                            (açılış)
                          </span>
                        ) : null}
                      </td>
                      <td
                        className={`py-2 ${!r.isOpening && r.gelirNakit ? "font-medium text-[#1f6b4a]" : ""}`}
                      >
                        {r.isOpening && r.method === "cash"
                          ? formatEur(r.amount)
                          : r.gelirNakit
                            ? formatEur(r.gelirNakit)
                            : "—"}
                      </td>
                      <td
                        className={`py-2 ${!r.isOpening && r.gelirBanka ? "font-medium text-[#1f6b4a]" : ""}`}
                      >
                        {r.isOpening && r.method === "bank"
                          ? formatEur(r.amount)
                          : r.gelirBanka
                            ? formatEur(r.gelirBanka)
                            : "—"}
                      </td>
                      <td
                        className={`py-2 ${r.giderNakit ? "font-medium text-[#6b3a4e]" : ""}`}
                      >
                        {r.giderNakit ? formatEur(r.giderNakit) : "—"}
                      </td>
                      <td
                        className={`py-2 ${r.giderBanka ? "font-medium text-[#6b3a4e]" : ""}`}
                      >
                        {r.giderBanka ? formatEur(r.giderBanka) : "—"}
                      </td>
                      <td className="py-2 print:hidden">
                        {r.manual ? (
                          <div className="flex gap-1">
                            <button
                              type="button"
                              className={`${btnGhost} px-2 py-1 text-xs`}
                              disabled={busy}
                              onClick={() => startEdit(r)}
                            >
                              Düzelt
                            </button>
                            <button
                              type="button"
                              className={`${btnGhost} px-2 py-1 text-xs text-red-700`}
                              disabled={busy}
                              onClick={() => removeManual(r)}
                            >
                              Sil
                            </button>
                          </div>
                        ) : r.isOpening ? (
                          <button
                            type="button"
                            className={`${btnGhost} px-2 py-1 text-xs text-red-700`}
                            disabled={busy}
                            onClick={() => removeOpening(r)}
                          >
                            Sil
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  )
                )}
                {!data.rows.length ? (
                  <tr>
                    <td colSpan={7} className="py-4 text-(--muted)">
                      Bu ay kasa hareketi yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
              {data.rows.length ? (
                <tfoot>
                  <tr className="border-t border-(--line) bg-[#1f6b4a] font-medium text-white">
                    <td className="py-2" colSpan={2}>
                      Dönem gelir / gider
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
                    <td className="print:hidden" />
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

const CARD_TONE = {
  gold: { bar: "#9a6412", soft: "#fbf3df", ink: "#5c3b08" },
  green: { bar: "#1f6b4a", soft: "#e7f3ec", ink: "#143d2b" },
  blue: { bar: "#1d4e89", soft: "#e7f0f8", ink: "#163a66" },
  rose: { bar: "#6b3a4e", soft: "#f7eef2", ink: "#6b3a4e" },
  total: { bar: "#143d2b", soft: "#1f6b4a", ink: "#ffffff" },
} as const;

function Summary({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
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
        className="mb-2 h-1 w-8 rounded-full"
        style={{ background: colors.bar }}
      />
      <div className="text-xs">{label}</div>
      <div className="mt-1 text-lg font-medium">{formatEur(value)}</div>
    </div>
  );
}
