"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
  todayInputValue,
  dateInputToIso,
  toDateInputValue,
} from "@/lib/utils";
import { useRegisterShare } from "@/components/share/ShareContext";
import { readJsonBody, jsonErrorMessage } from "@/lib/http";

type Party = { _id: string; name: string; type?: string };

type OpenSale = {
  id: string;
  date: string;
  partyId?: string;
  partyName: string;
  partyTypeLabel: string;
  detail: string;
  isOpening?: boolean;
  note?: string;
  lastPayment?: { date: string; amount: number; method: string } | null;
  total: number;
  paid: number;
  remaining: number;
};

type CustomerBalance = {
  partyName: string;
  partyTypeLabel: string;
  total: number;
  paid: number;
  remaining: number;
};

type AllItem = {
  id: string;
  date: string;
  kindLabel: string;
  name: string;
  detail: string;
  amount: number;
  note: string;
};

type Payload = {
  totals: {
    storeOpen: number;
    wholesaleOpen: number;
    wholesaleTeoOpen: number;
    otherOpen: number;
    combined: number;
  };
  openSales: OpenSale[];
  customerBalances: CustomerBalance[];
  allItems: AllItem[];
};

export default function AlacaklarPage() {
  const [data, setData] = useState<Payload | null>(null);
  const [parties, setParties] = useState<Party[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [msgError, setMsgError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [partyId, setPartyId] = useState("");
  const [date, setDate] = useState(todayInputValue());
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [paidAmount, setPaidAmount] = useState("");
  const [payMethod, setPayMethod] = useState("cash");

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

  const load = useCallback(() => {
    setLoading(true);
    return fetch("/api/receivables")
      .then(async (res) => {
        const json = await readJsonBody<Payload>(res);
        if (!res.ok) {
          throw new Error(jsonErrorMessage(json, "Alacaklar yüklenemedi"));
        }
        if (!json) throw new Error("Alacaklar yüklenemedi");
        setData(json);
        setError("");
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Hata"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
    fetch("/api/parties?type=store,wholesale,wholesale_teo,person")
      .then(async (r) => {
        const list = await readJsonBody(r);
        if (Array.isArray(list)) setParties(list);
      })
      .catch(() => {});
  }, [load]);

  useRegisterShare(
    data
      ? {
          title: "Smyrni — Alacaklar",
          text: [
            "*Smyrni — Alacaklar (müşteri bakiyeleri)*",
            `Tarih: ${new Date().toLocaleDateString("tr-TR")}`,
            "",
            `Şube: ${formatEur(data.totals.storeOpen)}`,
            `Toptan: ${formatEur(data.totals.wholesaleOpen)}`,
            `Toptan TEO: ${formatEur(data.totals.wholesaleTeoOpen)}`,
            `Toplam açık alacak: ${formatEur(data.totals.combined)}`,
            "",
            "*Müşteri bakiyeleri:*",
            ...data.customerBalances.map(
              (c) =>
                `${c.partyName} (${c.partyTypeLabel}): ciro ${formatEur(c.total)} · tahsil ${formatEur(c.paid)} · *kalan ${formatEur(c.remaining)}*`
            ),
            !data.customerBalances.length ? "Açık bakiye yok." : "",
          ]
            .filter(Boolean)
            .join("\n"),
        }
      : null
  );

  function resetForm() {
    setEditingId(null);
    setPartyId("");
    setDate(todayInputValue());
    setAmount("");
    setNote("");
    setPaidAmount("");
    setPayMethod("cash");
  }

  function startEdit(s: OpenSale) {
    if (!s.isOpening) return;
    setEditingId(s.id);
    setPartyId(s.partyId || "");
    setDate(toDateInputValue(s.date));
    setAmount(String(s.total));
    setNote(s.note || "");
    setPaidAmount(String(s.paid ?? 0));
    setPayMethod(s.lastPayment?.method === "bank" ? "bank" : "cash");
    setMsg("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function removeOpening(s: OpenSale) {
    if (!s.isOpening) return;
    if (
      !window.confirm(
        `${s.partyName} açılış alacağı silinsin mi?${
          s.paid > 0 ? " Tahsilatlar da silinir." : ""
        }`
      )
    ) {
      return;
    }
    setBusy(true);
    const res = await fetch(`/api/receivables/opening/${s.id}`, {
      method: "DELETE",
    });
    const json = await readJsonBody(res);
    setBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(json, "Silinemedi"));
      return;
    }
    if (editingId === s.id) resetForm();
    setMsgError(false);
    setMsg("Açılış alacağı silindi");
    load();
  }

  async function submitOpening(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(amount);
    if (!partyId || !(amt > 0)) {
      setMsgError(true);
      setMsg("Müşteri ve tutar zorunlu");
      return;
    }

    if (editingId) {
      const paid = Math.max(0, Number(paidAmount) || 0);
      setBusy(true);
      const res = await fetch(`/api/receivables/opening/${editingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          partyId,
          date: dateInputToIso(date),
          amount: amt,
          note: note.trim() || undefined,
          paidAmount: paid,
          paymentMethod: paid > 0 ? payMethod : undefined,
        }),
      });
      const json = await readJsonBody(res);
      setBusy(false);
      if (!res.ok) {
        setMsgError(true);
        setMsg(jsonErrorMessage(json, "Güncellenemedi"));
        return;
      }
      setMsgError(false);
      setMsg(`Açılış alacağı güncellendi — ${formatEur(amt)}`);
      resetForm();
      load();
      return;
    }

    const paid = Math.max(0, Number(paidAmount) || 0);
    if (paid > amt + 0.0001) {
      setMsgError(true);
      setMsg("Tahsilat alacaktan büyük olamaz");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/receivables/opening", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        partyId,
        date: dateInputToIso(date),
        amount: amt,
        note: note.trim() || undefined,
        paidAmount: paid > 0 ? paid : undefined,
        paymentMethod: paid > 0 ? payMethod : undefined,
      }),
    });
    const json = await readJsonBody(res);
    setBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(json, "Kaydedilemedi"));
      return;
    }
    setMsgError(false);
    setMsg(`Açılış alacağı kaydedildi — ${formatEur(amt)}`);
    resetForm();
    load();
  }

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Alacaklar"
          description="Şube / toptan açık alacaklar. Mevcut borçlar için açılış alacağı; tahsilat günlük satışlardan."
          actions={
            <div className="flex flex-wrap gap-2">
              <Link href="/tepsi" className={btnGhost}>
                Günlük satışlar / tahsilat
              </Link>
              <Link href="/cari/hesap-ozeti" className={btnGhost}>
                Hesap özeti
              </Link>
              <Link href="/borclar" className={btnGhost}>
                Borçlar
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
      </div>

      <div className="mb-4 hidden print:block">
        <h1 className="text-xl font-semibold">Smyrni — Alacaklar</h1>
        <p className="mt-1 text-sm">
          {new Date().toLocaleDateString("tr-TR")}
        </p>
      </div>

      {error ? (
        <p className="mb-3 text-sm text-red-700 print:hidden">{error}</p>
      ) : null}
      {msg ? (
        <p
          className={`mb-3 text-sm print:hidden ${msgError ? "text-red-700" : "text-(--accent)"}`}
        >
          {msg}
        </p>
      ) : null}
      {loading ? (
        <p className="text-sm text-(--muted) print:hidden">Yükleniyor…</p>
      ) : null}

      <Panel className="mb-4 print:hidden">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-medium">
            {editingId ? "Açılış alacağı düzenle" : "Açılış alacağı"}
          </h3>
          {editingId ? (
            <button type="button" className={btnGhost} onClick={resetForm}>
              İptal
            </button>
          ) : null}
        </div>
        <p className="mb-3 text-sm text-(--muted)">
          Sisteme geçmeden önceki açık borçlar. Ciro / kar-zarara yazılmaz;
          alacak ve hesap özetine girer.
        </p>
        <form
          onSubmit={submitOpening}
          className="grid gap-3 md:grid-cols-2 lg:grid-cols-5"
        >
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
          <Field label="Peşin tahsilat (opsiyonel)">
            <input
              className={inputClass}
              type="number"
              step="any"
              min="0"
              value={paidAmount}
              onChange={(e) => setPaidAmount(e.target.value)}
              placeholder="0"
            />
          </Field>
          <Field label="Tahsilat yöntemi">
            <select
              className={inputClass}
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value)}
              disabled={!(Number(paidAmount) > 0)}
            >
              <option value="cash">Nakit</option>
              <option value="bank">Banka</option>
            </select>
          </Field>
          <Field label="Not">
            <input
              className={inputClass}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Açılış alacağı"
            />
          </Field>
          <div className="lg:col-span-5">
            <button className={btnPrimary} type="submit" disabled={busy}>
              {busy
                ? "Kaydediliyor…"
                : editingId
                  ? "Güncelle"
                  : "Açılış alacağını kaydet"}
            </button>
          </div>
        </form>
      </Panel>

      {data ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <SummaryCard label="Şube alacak" value={data.totals.storeOpen} />
            <SummaryCard
              label="Toptan alacak"
              value={data.totals.wholesaleOpen}
            />
            <SummaryCard
              label="Toptan TEO alacak"
              value={data.totals.wholesaleTeoOpen}
            />
            <SummaryCard label="Diğer" value={data.totals.otherOpen} />
            <SummaryCard
              label="Toplam açık alacak"
              value={data.totals.combined}
              emphasize
            />
          </div>

          <Panel className="overflow-x-auto print:border print:p-2">
            <h3 className="mb-2 text-sm font-medium">Tüm kalemler</h3>
            <table className="w-full min-w-140 text-left text-sm">
              <thead className="text-(--muted)">
                <tr>
                  <th className="pb-2 font-medium">Tarih</th>
                  <th className="pb-2 font-medium">Tür</th>
                  <th className="pb-2 font-medium">Müşteri</th>
                  <th className="pb-2 font-medium">Detay</th>
                  <th className="pb-2 font-medium">Kalan</th>
                  <th className="pb-2 font-medium">Not</th>
                </tr>
              </thead>
              <tbody>
                {data.allItems.map((row) => (
                  <tr key={row.id} className="border-t border-(--line)">
                    <td className="py-2">{formatDateTr(row.date)}</td>
                    <td className="py-2">{row.kindLabel}</td>
                    <td className="py-2 font-medium">{row.name}</td>
                    <td className="py-2 text-(--muted)">{row.detail}</td>
                    <td className="py-2 font-medium">
                      {formatEur(row.amount)}
                    </td>
                    <td className="py-2 text-xs text-(--muted)">{row.note}</td>
                  </tr>
                ))}
                {!data.allItems.length ? (
                  <tr>
                    <td colSpan={6} className="py-4 text-(--muted)">
                      Açık alacak yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </Panel>

          <Panel className="overflow-x-auto print:border print:p-2">
            <h3 className="mb-2 text-sm font-medium">Açık satışlar / açılış</h3>
            <table className="w-full min-w-140 text-left text-sm">
              <thead className="text-(--muted)">
                <tr>
                  <th className="pb-2 font-medium">Tarih</th>
                  <th className="pb-2 font-medium">Müşteri</th>
                  <th className="pb-2 font-medium">Tür</th>
                  <th className="pb-2 font-medium">Detay</th>
                  <th className="pb-2 font-medium">Tutar</th>
                  <th className="pb-2 font-medium">Tahsil</th>
                  <th className="pb-2 font-medium">Kalan</th>
                  <th className="pb-2 font-medium print:hidden w-28" />
                </tr>
              </thead>
              <tbody>
                {data.openSales.map((s) => (
                  <tr key={s.id} className="border-t border-(--line)">
                    <td className="py-2">{formatDateTr(s.date)}</td>
                    <td className="py-2">{s.partyName}</td>
                    <td className="py-2">{s.partyTypeLabel}</td>
                    <td className="py-2 text-(--muted)">
                      {s.detail}
                      {s.isOpening ? (
                        <span className="ml-1 text-xs">(açılış)</span>
                      ) : null}
                    </td>
                    <td className="py-2">{formatEur(s.total)}</td>
                    <td className="py-2">{formatEur(s.paid)}</td>
                    <td className="py-2 font-medium">
                      {formatEur(s.remaining)}
                    </td>
                    <td className="py-2 print:hidden">
                      {s.isOpening ? (
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            className={`${btnGhost} px-2 py-1 text-xs`}
                            disabled={busy}
                            onClick={() => startEdit(s)}
                          >
                            Düzenle
                          </button>
                          <button
                            type="button"
                            className={`${btnGhost} px-2 py-1 text-xs text-red-700`}
                            disabled={busy}
                            onClick={() => removeOpening(s)}
                          >
                            Sil
                          </button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {!data.openSales.length ? (
                  <tr>
                    <td colSpan={8} className="py-4 text-(--muted)">
                      Açık satış alacağı yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </Panel>

          {data.customerBalances.length ? (
            <Panel className="overflow-x-auto print:border print:p-2">
              <h3 className="mb-2 text-sm font-medium">
                Müşteri bakiyeleri
              </h3>
              <table className="w-full text-left text-sm">
                <thead className="text-(--muted)">
                  <tr>
                    <th className="pb-2 font-medium">Müşteri</th>
                    <th className="pb-2 font-medium">Tür</th>
                    <th className="pb-2 font-medium">Toplam</th>
                    <th className="pb-2 font-medium">Tahsil</th>
                    <th className="pb-2 font-medium">Kalan</th>
                  </tr>
                </thead>
                <tbody>
                  {data.customerBalances.map((c) => (
                    <tr
                      key={`${c.partyTypeLabel}-${c.partyName}`}
                      className="border-t border-(--line)"
                    >
                      <td className="py-2">{c.partyName}</td>
                      <td className="py-2">{c.partyTypeLabel}</td>
                      <td className="py-2">{formatEur(c.total)}</td>
                      <td className="py-2">{formatEur(c.paid)}</td>
                      <td className="py-2 font-medium">
                        {formatEur(c.remaining)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          ) : null}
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
      <div className="mt-1 text-lg font-medium">{formatEur(value)}</div>
    </div>
  );
}
