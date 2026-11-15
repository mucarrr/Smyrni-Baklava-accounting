"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
  partyType: string;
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

type CreditRow = {
  partyName: string;
  partyTypeLabel: string;
  saleCredit: number;
};

type Payload = {
  credits?: CreditRow[];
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
  const router = useRouter();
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
    if (!s.isOpening) {
      router.push(`/tepsi?duzenle=${encodeURIComponent(s.id)}`);
      return;
    }
    setEditingId(s.id);
    setPartyId(s.partyId || "");
    setDate(toDateInputValue(s.date));
    setAmount(String(s.total));
    setNote(s.note || "");
    setPaidAmount(String(s.paid ?? 0));
    setPayMethod(s.lastPayment?.method === "bank" ? "bank" : "cash");
    setMsg("");
    document
      .getElementById("acilis-alacagi")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function removeRow(s: OpenSale) {
    const label = s.isOpening ? "açılış alacağı" : "satışı";
    if (
      !window.confirm(
        `${s.partyName} ${label} silinsin mi?${
          s.paid > 0 ? " Tahsilatlar da silinir." : ""
        }`
      )
    ) {
      return;
    }
    setBusy(true);
    const res = await fetch(
      s.isOpening
        ? `/api/receivables/opening/${s.id}`
        : `/api/sales/${s.id}`,
      { method: "DELETE" }
    );
    const json = await readJsonBody(res);
    setBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(json, "Silinemedi"));
      return;
    }
    if (editingId === s.id) resetForm();
    setMsgError(false);
    setMsg(s.isOpening ? "Açılış alacağı silindi" : "Satış silindi");
    load();
  }

  async function submitOpening(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(amount);
    if (!partyId || !Number.isFinite(amt) || amt === 0) {
      setMsgError(true);
      setMsg("Müşteri ve tutar zorunlu");
      return;
    }

    if (editingId) {
      const paid = amt < 0 ? 0 : Math.max(0, Number(paidAmount) || 0);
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

    const paid = amt < 0 ? 0 : Math.max(0, Number(paidAmount) || 0);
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

      {data ? <ReceivablesPrint data={data} /> : null}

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


      {data ? (
        <div className="space-y-4 print:hidden">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <SummaryCard
              label="Şube alacak"
              value={data.totals.storeOpen}
              tone={PRINT_TONES.store}
            />
            <SummaryCard
              label="Toptan alacak"
              value={data.totals.wholesaleOpen}
              tone={PRINT_TONES.wholesale}
            />
            <SummaryCard
              label="Toptan TEO alacak"
              value={data.totals.wholesaleTeoOpen}
              tone={PRINT_TONES.teo}
            />
            <SummaryCard
              label="Diğer"
              value={data.totals.otherOpen}
              tone={PRINT_TONES.other}
            />
            <SummaryCard
              label="Toplam açık alacak"
              value={data.totals.combined}
              emphasize
            />
          </div>

          {(data.credits ?? []).length ? (
            <Panel className="overflow-x-auto print:border print:p-2">
              <h3 className="mb-2 rounded-md bg-[#9a6412] px-3 py-1.5 text-sm font-semibold text-white">
                Müşteri avansı
              </h3>
              <p className="mb-2 text-xs text-(--muted)">
                Fazla tahsilat. Borç yoksa burada durur, sonraki sevkiyata düşer.
              </p>
              <table className="w-full text-left text-sm">
                <thead className="tone-gold">
                  <tr>
                    <th className="pb-2 font-medium">Müşteri</th>
                    <th className="pb-2 font-medium">Tür</th>
                    <th className="pb-2 font-medium">Avans</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.credits ?? []).map((c) => (
                    <tr
                      key={`${c.partyTypeLabel}-${c.partyName}`}
                      className="border-t border-(--line)"
                    >
                      <td className="py-2">{c.partyName}</td>
                      <td className="py-2">{c.partyTypeLabel}</td>
                      <td className="py-2 font-medium">
                        {formatEur(c.saleCredit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          ) : null}

          {PRINT_GROUPS.map((group) => {
            const rows = data.customerBalances.filter(
              (c) => printGroupKey(c.partyType) === group.key
            );
            if (!rows.length) return null;
            const total = rows.reduce((s, r) => s + r.remaining, 0);
            return (
              <Panel
                key={group.key}
                className="overflow-x-auto print:border print:p-2"
              >
                <ScreenBand
                  title={group.label}
                  total={total}
                  tone={group.tone}
                />
                <table className="w-full text-left text-sm">
                  <thead className="tone-green">
                    <tr>
                      <th className="pb-2 font-medium">Müşteri</th>
                      <th className="pb-2 font-medium">Toplam</th>
                      <th className="pb-2 font-medium">Tahsil</th>
                      <th className="pb-2 font-medium">Kalan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => (
                      <tr
                        key={`${c.partyType}-${c.partyName}`}
                        className="border-t border-(--line)"
                      >
                        <td className="py-2">{c.partyName}</td>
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
            );
          })}
        </div>
      ) : null}

<div id="acilis-alacagi" className="scroll-mt-4">
      <Panel className="mt-4 print:hidden">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h3 className="rounded-md bg-[#1f6b4a] px-3 py-1.5 text-sm font-semibold text-white">
            {editingId ? "Açılış alacağı düzenle" : "Açılış alacağı"}
          </h3>
          {editingId ? (
            <button type="button" className={btnGhost} onClick={resetForm}>
              İptal
            </button>
          ) : null}
        </div>
        <p className="mb-3 text-sm text-(--muted)">
          Sisteme geçmeden önceki bakiye. Artı = müşteri borçlu, eksi = fazla
          ödeme (avans). Ciro / kar-zarara yazılmaz.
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
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Borç artı, fazla ödeme eksi"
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
              disabled={Number(amount) < 0}
            />
          </Field>
          <Field label="Tahsilat yöntemi">
            <select
              className={inputClass}
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value)}
              disabled={Number(amount) < 0 || !(Number(paidAmount) > 0)}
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
</div>

      {data ? (
        <div className="mt-4 space-y-4 print:hidden">
          <Panel className="overflow-x-auto print:border print:p-2">
            <h3 className="mb-2 rounded-md bg-[#1f6b4a] px-3 py-1.5 text-sm font-semibold text-white">
              Açık satışlar / açılış
            </h3>
            <table className="w-full min-w-140 text-left text-sm">
              <thead className="tone-green">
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
                          onClick={() => removeRow(s)}
                        >
                          Sil
                        </button>
                      </div>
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

          <Panel className="overflow-x-auto print:border print:p-2">
            <h3 className="mb-2 rounded-md bg-[#1d4e89] px-3 py-1.5 text-sm font-semibold text-white">
              Tüm kalemler
            </h3>
            <table className="w-full min-w-140 text-left text-sm">
              <thead className="tone-blue">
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
        </div>
      ) : null}
    </div>
  );
}

const PRINT_TONES = {
  store: { bar: "#1f6b4a", soft: "#e7f3ec", ink: "#143d2b" },
  wholesale: { bar: "#9a6412", soft: "#fbf3df", ink: "#5c3b08" },
  teo: { bar: "#1d4e89", soft: "#e7f0f8", ink: "#163a66" },
  other: { bar: "#6b3a4e", soft: "#f7eef2", ink: "#4a2433" },
} as const;

const PRINT_GROUPS = [
  { key: "store", label: "Şube", tone: PRINT_TONES.store },
  { key: "wholesale", label: "Toptan", tone: PRINT_TONES.wholesale },
  { key: "wholesale_teo", label: "Toptan TEO", tone: PRINT_TONES.teo },
  { key: "other", label: "Diğer", tone: PRINT_TONES.other },
] as const;

function printGroupKey(type: string) {
  if (type === "store" || type === "wholesale" || type === "wholesale_teo") {
    return type;
  }
  return "other";
}

function ReceivablesPrint({ data }: { data: Payload }) {
  const chips = [
    { label: "Şube", value: data.totals.storeOpen, tone: PRINT_TONES.store },
    { label: "Toptan", value: data.totals.wholesaleOpen, tone: PRINT_TONES.wholesale },
    {
      label: "Toptan TEO",
      value: data.totals.wholesaleTeoOpen,
      tone: PRINT_TONES.teo,
    },
    { label: "Diğer", value: data.totals.otherOpen, tone: PRINT_TONES.other },
  ];

  return (
    <div className="hidden print:block">
      <div className="mb-3 flex items-end justify-between border-b-2 border-[#1d4e89] pb-2">
        <div>
          <p className="text-[10px] font-medium tracking-[0.14em] text-[#1d4e89]">
            SMYRNI
          </p>
          <h1 className="text-lg leading-tight font-semibold">Alacaklar</h1>
          <p className="text-xs text-[#5a6a60]">
            Güncel açık alacak · {new Date().toLocaleDateString("tr-TR")}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[10px] tracking-wide text-[#5a6a60]">
            ALACAKLAR TOPLAMI
          </p>
          <p className="text-lg font-semibold text-[#1d4e89]">
            {formatEur(data.totals.combined)}
          </p>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-4 gap-2">
        {chips.map((chip) => (
          <div
            key={chip.label}
            className="rounded-md px-2 py-1.5"
            style={{ background: chip.tone.soft, color: chip.tone.ink }}
          >
            <div
              className="mb-0.5 h-1 w-8 rounded-full"
              style={{ background: chip.tone.bar }}
            />
            <p className="text-[10px]">{chip.label}</p>
            <p className="text-sm font-semibold">{formatEur(chip.value)}</p>
          </div>
        ))}
      </div>

      {PRINT_GROUPS.map((group) => {
        const rows = data.customerBalances.filter(
          (c) => printGroupKey(c.partyType) === group.key
        );
        if (!rows.length) return null;
        const total = rows.reduce((s, r) => s + r.remaining, 0);
        return (
          <section key={group.key} className="mt-4 break-inside-avoid">
            <div
              className="mb-1 flex items-center justify-between rounded-sm px-2 py-1 text-[12px] text-white"
              style={{ background: group.tone.bar }}
            >
              <span className="font-semibold tracking-wide">{group.label}</span>
              <span className="font-semibold">{formatEur(total)}</span>
            </div>
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr style={{ background: group.tone.soft, color: group.tone.ink }}>
                  <th className="px-2 py-1 font-medium">Müşteri</th>
                  <th className="px-2 py-1 text-right font-medium">Toplam</th>
                  <th className="px-2 py-1 text-right font-medium">Tahsil</th>
                  <th className="px-2 py-1 text-right font-medium">Kalan</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr
                    key={r.partyName}
                    style={{
                      background: i % 2 === 1 ? group.tone.soft : "white",
                    }}
                  >
                    <td className="px-2 py-1 font-medium">{r.partyName}</td>
                    <td className="px-2 py-1 text-right">{formatEur(r.total)}</td>
                    <td className="px-2 py-1 text-right">{formatEur(r.paid)}</td>
                    <td className="px-2 py-1 text-right font-medium">
                      {formatEur(r.remaining)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}

function ScreenBand({
  title,
  total,
  tone,
}: {
  title: string;
  total: number;
  tone: { bar: string; soft: string; ink: string };
}) {
  return (
    <div
      className="mb-3 flex items-center justify-between rounded-md px-3 py-2 text-sm text-white"
      style={{ background: tone.bar }}
    >
      <h3 className="font-semibold tracking-wide">{title}</h3>
      <span className="font-semibold">{formatEur(total)}</span>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  emphasize,
  tone,
}: {
  label: string;
  value: number;
  emphasize?: boolean;
  tone?: { bar: string; soft: string; ink: string };
}) {
  return (
    <div
      className={`rounded-lg border px-3 py-3 ${tone || emphasize ? "border-black" : "border-(--line) bg-(--panel)"}`}
      style={
        tone
          ? { background: tone.soft, color: tone.ink }
          : emphasize
            ? { background: "#1d4e89", color: "white" }
            : undefined
      }
    >
      {tone ? (
        <div
          className="mb-2 h-1 w-8 rounded-full"
          style={{ background: tone.bar }}
        />
      ) : null}
      <div className={`text-xs ${tone || emphasize ? "" : "text-(--muted)"}`}>
        {label}
      </div>
      <div className="mt-1 text-lg font-medium">{formatEur(value)}</div>
    </div>
  );
}
