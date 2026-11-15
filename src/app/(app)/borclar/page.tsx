"use client";

import { useCallback, useEffect, useState } from "react";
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
  upperTr,
  formatDateTr,
  todayInputValue,
  dateInputToIso,
  toDateInputValue,
} from "@/lib/utils";
import { useRegisterShare } from "@/components/share/ShareContext";
import { readJsonBody, jsonErrorMessage } from "@/lib/http";

type Party = { _id: string; name: string; type?: string };

type SupplierInvoice = {
  id: string;
  date: string;
  partyId?: string;
  partyName: string;
  partyType?: string;
  detail: string;
  isOpening?: boolean;
  note?: string;
  payMethod?: string;
  total: number;
  paid: number;
  remaining: number;
};

type SupplierBalance = {
  partyName: string;
  total: number;
  paid: number;
  remaining: number;
};

type ExpenseDebt = {
  id: string;
  date: string;
  category: string;
  description: string;
  partyId?: string;
  partyName?: string;
  partyType?: string;
  isOpening?: boolean;
  method?: string;
  total: number;
  paid: number;
  remaining: number;
};

type SalaryRow = {
  id: string;
  partyName: string;
  amount: number;
};

type AllItem = {
  id: string;
  source: string;
  date: string;
  kindLabel: string;
  name: string;
  detail: string;
  amount: number;
  note: string;
};

type DebtsPayload = {
  totals: {
    supplierOpen: number;
    personOpen: number;
    staffOpen: number;
    expenseOpen: number;
    salaryMonthly: number;
    combined: number;
  };
  supplierInvoices: SupplierInvoice[];
  personInvoices: SupplierInvoice[];
  supplierBalances: SupplierBalance[];
  personBalances: SupplierBalance[];
  staffDebts: ExpenseDebt[];
  staffBalances: SupplierBalance[];
  expenseDebts: ExpenseDebt[];
  salaries: SalaryRow[];
  allItems: AllItem[];
};

export default function BorclarPage() {
  const [data, setData] = useState<DebtsPayload | null>(null);
  const [suppliers, setSuppliers] = useState<Party[]>([]);
  const [staffParties, setStaffParties] = useState<Party[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [msgError, setMsgError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingSource, setEditingSource] = useState<
    "purchase" | "expense" | null
  >(null);

  const [kind, setKind] = useState<
    "supplier" | "person" | "staff" | "expense"
  >("supplier");
  const [partyId, setPartyId] = useState("");
  const [date, setDate] = useState(todayInputValue());
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("diğer");
  const [note, setNote] = useState("");
  const [paidAmount, setPaidAmount] = useState("");
  const [payMethod, setPayMethod] = useState("cash");

  const load = useCallback(() => {
    setLoading(true);
    return fetch("/api/debts")
      .then(async (res) => {
        const json = await readJsonBody<DebtsPayload>(res);
        if (!res.ok) throw new Error(jsonErrorMessage(json, "Yüklenemedi"));
        setData(json);
        setError("");
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Hata"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
    fetch("/api/parties?type=supplier,person")
      .then((r) => readJsonBody(r))
      .then((list) => {
        if (Array.isArray(list)) setSuppliers(list);
      });
    fetch("/api/parties?type=staff")
      .then((r) => readJsonBody(r))
      .then((list) => {
        if (Array.isArray(list)) setStaffParties(list);
      });
  }, [load]);

  useRegisterShare(
    data
      ? {
          title: "Smyrni — Borçlar",
          text: [
            "*Smyrni — Borçlar*",
            `Tarih: ${new Date().toLocaleDateString("tr-TR")}`,
            "",
            `Tedarikçi açık: ${formatEur(data.totals.supplierOpen)}`,
            `Şahıs açık: ${formatEur(data.totals.personOpen ?? 0)}`,
            `Personel açık: ${formatEur(data.totals.staffOpen ?? 0)}`,
            `Sabit gider açık: ${formatEur(data.totals.expenseOpen)}`,
            `Toplam açık borç: ${formatEur(data.totals.combined)}`,
            "",
            "*Kalemler:*",
            ...data.allItems
              .slice(0, 40)
              .map(
                (r) =>
                  `${formatDateTr(r.date)} · ${r.kindLabel} · ${r.name}: ${formatEur(r.amount)}`
              ),
            data.allItems.length > 40 ? "…" : "",
          ]
            .filter(Boolean)
            .join("\n"),
        }
      : null
  );

  function resetForm() {
    setEditingId(null);
    setEditingSource(null);
    setKind("supplier");
    setPartyId("");
    setDate(todayInputValue());
    setAmount("");
    setCategory("diğer");
    setNote("");
    setPaidAmount("");
    setPayMethod("cash");
  }

  function startEditPurchase(p: SupplierInvoice) {
    if (!p.isOpening) return;
    setEditingId(p.id);
    setEditingSource("purchase");
    setKind(p.partyType === "person" ? "person" : "supplier");
    setPartyId(p.partyId || "");
    setDate(toDateInputValue(p.date));
    setAmount(String(p.total));
    setNote(p.note || "");
    setPaidAmount(String(p.paid ?? 0));
    setPayMethod(p.payMethod === "bank" ? "bank" : "cash");
    setMsg("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function startEditExpense(e: ExpenseDebt) {
    if (!e.isOpening) return;
    setEditingId(e.id);
    setEditingSource("expense");
    setKind(e.partyType === "staff" ? "staff" : "expense");
    setPartyId(e.partyId || "");
    setDate(toDateInputValue(e.date));
    setAmount(String(e.total));
    setCategory(e.category || "diğer");
    setNote(e.description || "");
    setPaidAmount(String(e.paid ?? 0));
    setPayMethod(e.method === "bank" ? "bank" : "cash");
    setMsg("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function removeOpening(
    id: string,
    source: "purchase" | "expense",
    label: string,
    paid: number
  ) {
    if (
      !window.confirm(
        `${label} açılış borcu silinsin mi?${
          paid > 0 ? " Ödemeler de silinir." : ""
        }`
      )
    ) {
      return;
    }
    setBusy(true);
    const res = await fetch(
      `/api/debts/opening/${id}?source=${source}`,
      { method: "DELETE" }
    );
    const json = await readJsonBody(res);
    setBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(json, "Silinemedi"));
      return;
    }
    if (editingId === id) resetForm();
    setMsgError(false);
    setMsg("Açılış borcu silindi");
    load();
  }

  async function submitOpening(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(amount);
    if (!(amt > 0)) {
      setMsgError(true);
      setMsg("Tutar zorunlu");
      return;
    }
    if ((kind === "supplier" || kind === "person") && !partyId) {
      setMsgError(true);
      setMsg(kind === "person" ? "Şahıs seç" : "Tedarikçi seç");
      return;
    }
    if (kind === "staff" && !partyId) {
      setMsgError(true);
      setMsg("Personel seç");
      return;
    }

    if (editingId && editingSource) {
      const paid = Math.max(0, Number(paidAmount) || 0);
      setBusy(true);
      const res = await fetch(`/api/debts/opening/${editingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          editingSource === "purchase"
            ? {
                source: "purchase",
                partyId,
                date: dateInputToIso(date),
                amount: amt,
                note: note.trim() || undefined,
                paidAmount: paid,
                paymentMethod: paid > 0 ? payMethod : undefined,
              }
            : {
                source: "expense",
                partyId: kind === "staff" ? partyId : undefined,
                date: dateInputToIso(date),
                amount: amt,
                category:
                  kind === "staff"
                    ? "maaş"
                    : category.trim() || "diğer",
                note: note.trim() || undefined,
                paidAmount: paid,
                paymentMethod: paid > 0 ? payMethod : undefined,
              }
        ),
      });
      const json = await readJsonBody(res);
      setBusy(false);
      if (!res.ok) {
        setMsgError(true);
        setMsg(jsonErrorMessage(json, "Güncellenemedi"));
        return;
      }
      setMsgError(false);
      setMsg(`Açılış borcu güncellendi — ${formatEur(amt)}`);
      resetForm();
      load();
      return;
    }

    const paid = Math.max(0, Number(paidAmount) || 0);
    if (paid > amt + 0.0001) {
      setMsgError(true);
      setMsg("Ödeme borçtan büyük olamaz");
      return;
    }

    setBusy(true);
    const body =
      kind === "supplier" || kind === "person"
        ? {
            kind: "supplier" as const,
            partyId,
            date: dateInputToIso(date),
            amount: amt,
            note: note.trim() || undefined,
            paidAmount: paid > 0 ? paid : undefined,
            paymentMethod: paid > 0 ? payMethod : undefined,
          }
        : kind === "staff"
          ? {
              kind: "staff" as const,
              partyId,
              date: dateInputToIso(date),
              amount: amt,
              note: note.trim() || undefined,
              paidAmount: paid > 0 ? paid : undefined,
              paymentMethod: paid > 0 ? payMethod : undefined,
            }
          : {
              kind: "expense" as const,
              date: dateInputToIso(date),
              amount: amt,
              category: category.trim() || "diğer",
              note: note.trim() || undefined,
              paidAmount: paid > 0 ? paid : undefined,
              paymentMethod: paid > 0 ? payMethod : undefined,
            };

    const res = await fetch("/api/debts/opening", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await readJsonBody(res);
    setBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(json, "Kaydedilemedi"));
      return;
    }
    setMsgError(false);
    setMsg(`Açılış borcu kaydedildi — ${formatEur(amt)}`);
    resetForm();
    load();
  }

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Borçlar"
          description="Tedarikçi ve sabit gider açık borçları. Mevcut borçlar için açılış borcu; ödeme Alımlar / Sabit giderler."
          actions={
            <div className="flex flex-wrap gap-2">
              <Link href="/alimlar" className={btnGhost}>
                Alımlar
              </Link>
              <Link href="/giderler" className={btnGhost}>
                Sabit giderler / ödeme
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
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 print:hidden">
            <SummaryCard
              label="Tedarikçi"
              value={data.totals.supplierOpen}
              tone={PRINT_TONES.supplier}
            />
            <SummaryCard
              label="Şahıs"
              value={data.totals.personOpen ?? 0}
              tone={PRINT_TONES.person}
            />
            <SummaryCard
              label="Personel"
              value={data.totals.staffOpen ?? 0}
              tone={PRINT_TONES.staff}
            />
            <SummaryCard
              label="Sabit gider"
              value={data.totals.expenseOpen}
              tone={PRINT_TONES.expense}
            />
            <SummaryCard
              label="Aylık maaş"
              value={data.totals.salaryMonthly}
            />
            <SummaryCard
              label="Toplam açık borç"
              value={data.totals.combined}
              emphasize
            />
          </div>

          <DebtsPrint data={data} />

          {/* Üst: PDF ile aynı özet sırası */}
          <div className="print:hidden space-y-4">
            {data.supplierBalances.length ? (
              <Panel className="overflow-x-auto">
                <h3 className="mb-2 rounded-md bg-[#1f6b4a] px-3 py-1.5 text-sm font-semibold text-white">
                  Tedarikçi bakiyeleri
                </h3>
                <table className="w-full text-left text-sm">
                  <thead className="tone-green">
                    <tr>
                      <th className="pb-2 font-medium">Tedarikçi</th>
                      <th className="pb-2 font-medium">Toplam borç</th>
                      <th className="pb-2 font-medium">Ödenen</th>
                      <th className="pb-2 font-medium">Kalan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.supplierBalances.map((s) => (
                      <tr
                        key={s.partyName}
                        className="border-t border-(--line)"
                      >
                        <td className="py-2">{s.partyName}</td>
                        <td className="py-2">{formatEur(s.total)}</td>
                        <td className="py-2">{formatEur(s.paid)}</td>
                        <td className="py-2 font-medium">
                          {formatEur(s.remaining)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
            ) : null}

            {(data.personBalances ?? []).length ? (
              <Panel className="overflow-x-auto">
                <h3 className="mb-2 rounded-md bg-[#9a6412] px-3 py-1.5 text-sm font-semibold text-white">
                  Şahıs bakiyeleri
                </h3>
                <table className="w-full text-left text-sm">
                  <thead className="tone-gold">
                    <tr>
                      <th className="pb-2 font-medium">Şahıs</th>
                      <th className="pb-2 font-medium">Toplam borç</th>
                      <th className="pb-2 font-medium">Ödenen</th>
                      <th className="pb-2 font-medium">Kalan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.personBalances ?? []).map((s) => (
                      <tr
                        key={s.partyName}
                        className="border-t border-(--line)"
                      >
                        <td className="py-2">{s.partyName}</td>
                        <td className="py-2">{formatEur(s.total)}</td>
                        <td className="py-2">{formatEur(s.paid)}</td>
                        <td className="py-2 font-medium">
                          {formatEur(s.remaining)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
            ) : null}

            {(data.staffBalances ?? []).length ? (
              <Panel className="overflow-x-auto">
                <h3 className="mb-2 rounded-md bg-[#1d4e89] px-3 py-1.5 text-sm font-semibold text-white">
                  Personel bakiyeleri
                </h3>
                <table className="w-full text-left text-sm">
                  <thead className="tone-blue">
                    <tr>
                      <th className="pb-2 font-medium">Personel</th>
                      <th className="pb-2 font-medium">Toplam borç</th>
                      <th className="pb-2 font-medium">Ödenen</th>
                      <th className="pb-2 font-medium">Kalan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.staffBalances ?? []).map((s) => (
                      <tr
                        key={s.partyName}
                        className="border-t border-(--line)"
                      >
                        <td className="py-2">{s.partyName}</td>
                        <td className="py-2">{formatEur(s.total)}</td>
                        <td className="py-2">{formatEur(s.paid)}</td>
                        <td className="py-2 font-medium">
                          {formatEur(s.remaining)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
            ) : null}

            {data.expenseDebts.length ? (
              <Panel className="overflow-x-auto">
                <ScreenBand
                  title="Sabit gider"
                  total={data.totals.expenseOpen}
                  tone={PRINT_TONES.expense}
                />
                <table className="w-full text-left text-sm">
                  <tbody>
                    {Array.from(
                      data.expenseDebts.reduce((map, row) => {
                        const key = upperTr(row.category || "diğer");
                        map.set(key, (map.get(key) ?? 0) + row.remaining);
                        return map;
                      }, new Map<string, number>())
                    )
                      .sort((a, b) => a[0].localeCompare(b[0], "tr"))
                      .map(([category, subtotal]) => (
                        <tr
                          key={category}
                          className="border-t border-(--line)"
                          style={{ background: PRINT_TONES.expense.soft }}
                        >
                          <td className="px-2 py-2 font-medium">{category}</td>
                          <td className="px-2 py-2 text-right font-medium">
                            {formatEur(subtotal)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </Panel>
            ) : null}
          </div>
        </div>
      ) : null}

      <Panel className="mt-4 print:hidden">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h3 className="rounded-md bg-[#9a6412] px-3 py-1.5 text-sm font-semibold text-white">
            {editingId ? "Açılış borcu düzenle" : "Açılış borcu"}
          </h3>
          {editingId ? (
            <button type="button" className={btnGhost} onClick={resetForm}>
              İptal
            </button>
          ) : null}
        </div>
        <p className="mb-3 text-sm text-(--muted)">
          Sisteme geçmeden önceki açık borçlar. Stok / kar-zarara yazılmaz;
          borç listesine ve ödemeye girer.
        </p>
        <form
          onSubmit={submitOpening}
          className="grid gap-3 md:grid-cols-2 lg:grid-cols-3"
        >
          <Field label="Tür">
            <select
              className={inputClass}
              value={kind}
              onChange={(e) => {
                setKind(
                  e.target.value as
                    | "supplier"
                    | "person"
                    | "staff"
                    | "expense"
                );
                setPartyId("");
              }}
              disabled={Boolean(editingId)}
            >
              <option value="supplier">Tedarikçi</option>
              <option value="person">Şahıs</option>
              <option value="staff">Personel</option>
              <option value="expense">Sabit gider</option>
            </select>
          </Field>
          {kind === "supplier" || kind === "person" ? (
            <Field label={kind === "person" ? "Şahıs" : "Tedarikçi"}>
              <select
                className={inputClass}
                value={partyId}
                onChange={(e) => setPartyId(e.target.value)}
                required
              >
                <option value="">Seç</option>
                {suppliers
                  .filter((s) =>
                    kind === "person"
                      ? s.type === "person"
                      : s.type === "supplier"
                  )
                  .map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </Field>
          ) : kind === "staff" ? (
            <Field label="Personel">
              <select
                className={inputClass}
                value={partyId}
                onChange={(e) => setPartyId(e.target.value)}
                required
              >
                <option value="">Seç</option>
                {staffParties.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label="Kategori">
              <select
                className={inputClass}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                required
              >
                {[
                  "kira",
                  "elektrik",
                  "su",
                  "doğalgaz",
                  "internet",
                  "telefon",
                  "sigorta",
                  "bakım",
                  "temizlik",
                  "muhasebe",
                  "vergi",
                  "demirbaş",
                  "EXTRA",
                  "EFKA",
                  "diğer",
                ].map((c) => (
                  <option key={c} value={c}>
                    {upperTr(c)}
                  </option>
                ))}
              </select>
            </Field>
          )}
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
          <Field label="Peşin ödeme (opsiyonel)">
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
          <Field label="Ödeme yöntemi">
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
              placeholder="Açılış borcu"
            />
          </Field>
          <div className="lg:col-span-3">
            <button className={btnPrimary} type="submit" disabled={busy}>
              {busy
                ? "Kaydediliyor…"
                : editingId
                  ? "Güncelle"
                  : "Açılış borcunu kaydet"}
            </button>
            {kind === "supplier" &&
            !suppliers.some((s) => s.type === "supplier") ? (
              <p className="mt-2 text-sm text-amber-700">
                Önce <Link href="/cari" className="underline">Cari</Link>
                ’den tedarikçi ekle.
              </p>
            ) : null}
            {kind === "person" &&
            !suppliers.some((s) => s.type === "person") ? (
              <p className="mt-2 text-sm text-amber-700">
                Önce <Link href="/cari" className="underline">Cari</Link>
                ’den şahıs ekle.
              </p>
            ) : null}
            {kind === "staff" ? (
              <p className="mt-2 text-sm text-(--muted)">
                Eski personelin açık borcu buradan. Cari’de aylık maaşı boş
                bırak; tutar girilirse her ay maaş yazılır.
              </p>
            ) : null}
            {kind === "staff" && !staffParties.length ? (
              <p className="mt-2 text-sm text-amber-700">
                Önce <Link href="/cari" className="underline">Cari</Link>
                ’den personel ekle.
              </p>
            ) : null}
          </div>
        </form>
      </Panel>

      {data ? (
        <div className="mt-4 space-y-4 print:hidden">
          <Panel className="overflow-x-auto print:border print:p-2">
            <ScreenBand
              title="Tedarikçi"
              total={data.totals.supplierOpen}
              tone={PRINT_TONES.supplier}
            />
            <table className="w-full min-w-140 text-left text-sm">
              <thead className="tone-green">
                <tr>
                  <th className="pb-2 font-medium">Tarih</th>
                  <th className="pb-2 font-medium">Tedarikçi</th>
                  <th className="pb-2 font-medium">Fatura</th>
                  <th className="pb-2 font-medium">Toplam</th>
                  <th className="pb-2 font-medium">Ödenen</th>
                  <th className="pb-2 font-medium">Kalan</th>
                  <th className="pb-2 font-medium print:hidden w-28" />
                </tr>
              </thead>
              <tbody>
                {data.supplierInvoices.map((p) => (
                  <tr key={p.id} className="border-t border-(--line)">
                    <td className="py-2">{formatDateTr(p.date)}</td>
                    <td className="py-2">{p.partyName}</td>
                    <td className="py-2">
                      {p.detail}
                      {p.isOpening ? (
                        <span className="ml-1 text-xs text-(--muted)">
                          (açılış)
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2">{formatEur(p.total)}</td>
                    <td className="py-2">{formatEur(p.paid)}</td>
                    <td className="py-2 font-medium">
                      {formatEur(p.remaining)}
                    </td>
                    <td className="py-2 print:hidden">
                      {p.isOpening ? (
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            className={`${btnGhost} px-2 py-1 text-xs`}
                            disabled={busy}
                            onClick={() => startEditPurchase(p)}
                          >
                            Düzenle
                          </button>
                          <button
                            type="button"
                            className={`${btnGhost} px-2 py-1 text-xs text-red-700`}
                            disabled={busy}
                            onClick={() =>
                              removeOpening(
                                p.id,
                                "purchase",
                                p.partyName,
                                p.paid
                              )
                            }
                          >
                            Sil
                          </button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {!data.supplierInvoices.length ? (
                  <tr>
                    <td colSpan={7} className="py-4 text-(--muted)">
                      Açık tedarikçi faturası yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </Panel>

          <Panel className="overflow-x-auto print:border print:p-2">
            <ScreenBand
              title="Şahıs"
              total={data.totals.personOpen ?? 0}
              tone={PRINT_TONES.person}
            />
            <table className="w-full min-w-140 text-left text-sm">
              <thead className="tone-gold">
                <tr>
                  <th className="pb-2 font-medium">Tarih</th>
                  <th className="pb-2 font-medium">Şahıs</th>
                  <th className="pb-2 font-medium">Detay</th>
                  <th className="pb-2 font-medium">Toplam</th>
                  <th className="pb-2 font-medium">Ödenen</th>
                  <th className="pb-2 font-medium">Kalan</th>
                  <th className="pb-2 font-medium print:hidden w-28" />
                </tr>
              </thead>
              <tbody>
                {(data.personInvoices ?? []).map((p) => (
                  <tr key={p.id} className="border-t border-(--line)">
                    <td className="py-2">{formatDateTr(p.date)}</td>
                    <td className="py-2">{p.partyName}</td>
                    <td className="py-2">
                      {p.detail}
                      {p.isOpening ? (
                        <span className="ml-1 text-xs text-(--muted)">
                          (açılış)
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2">{formatEur(p.total)}</td>
                    <td className="py-2">{formatEur(p.paid)}</td>
                    <td className="py-2 font-medium">
                      {formatEur(p.remaining)}
                    </td>
                    <td className="py-2 print:hidden">
                      {p.isOpening ? (
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            className={`${btnGhost} px-2 py-1 text-xs`}
                            disabled={busy}
                            onClick={() => startEditPurchase(p)}
                          >
                            Düzenle
                          </button>
                          <button
                            type="button"
                            className={`${btnGhost} px-2 py-1 text-xs text-red-700`}
                            disabled={busy}
                            onClick={() =>
                              removeOpening(
                                p.id,
                                "purchase",
                                p.partyName,
                                p.paid
                              )
                            }
                          >
                            Sil
                          </button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {!(data.personInvoices ?? []).length ? (
                  <tr>
                    <td colSpan={7} className="py-4 text-(--muted)">
                      Açık şahıs borcu yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </Panel>

          <Panel className="overflow-x-auto">
            <ScreenBand
              title="Sabit gider"
              total={data.totals.expenseOpen}
              tone={PRINT_TONES.expense}
            />
            <table className="w-full min-w-140 text-left text-sm">
              <thead className="tone-rose">
                <tr>
                  <th className="pb-2 font-medium">Tarih</th>
                  <th className="pb-2 font-medium">Kategori</th>
                  <th className="pb-2 font-medium">Açıklama</th>
                  <th className="pb-2 font-medium">Borç</th>
                  <th className="pb-2 font-medium">Ödenen</th>
                  <th className="pb-2 font-medium">Kalan</th>
                  <th className="pb-2 font-medium w-28" />
                </tr>
              </thead>
              <tbody>
                {data.expenseDebts.map((e) => (
                  <tr key={e.id} className="border-t border-(--line)">
                    <td className="py-2">{formatDateTr(e.date)}</td>
                    <td className="py-2">
                      {upperTr(e.category)}
                      {e.isOpening ? (
                        <span className="ml-1 text-xs text-(--muted)">
                          (açılış)
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2">{e.description || "—"}</td>
                    <td className="py-2">{formatEur(e.total)}</td>
                    <td className="py-2">{formatEur(e.paid)}</td>
                    <td className="py-2 font-medium">
                      {formatEur(e.remaining)}
                    </td>
                    <td className="py-2">
                      {e.isOpening ? (
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            className={`${btnGhost} px-2 py-1 text-xs`}
                            disabled={busy}
                            onClick={() => startEditExpense(e)}
                          >
                            Düzenle
                          </button>
                          <button
                            type="button"
                            className={`${btnGhost} px-2 py-1 text-xs text-red-700`}
                            disabled={busy}
                            onClick={() =>
                              removeOpening(
                                e.id,
                                "expense",
                                e.category,
                                e.paid
                              )
                            }
                          >
                            Sil
                          </button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {!data.expenseDebts.length ? (
                  <tr>
                    <td colSpan={7} className="py-4 text-(--muted)">
                      Açık sabit gider borcu yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </Panel>

          <Panel className="overflow-x-auto">
            <ScreenBand
              title="Personel"
              total={data.totals.staffOpen ?? 0}
              tone={PRINT_TONES.staff}
            />
            <table className="w-full min-w-140 text-left text-sm">
              <thead className="tone-blue">
                <tr>
                  <th className="pb-2 font-medium">Tarih</th>
                  <th className="pb-2 font-medium">Personel</th>
                  <th className="pb-2 font-medium">Detay</th>
                  <th className="pb-2 font-medium">Borç</th>
                  <th className="pb-2 font-medium">Ödenen</th>
                  <th className="pb-2 font-medium">Kalan</th>
                  <th className="pb-2 font-medium w-28" />
                </tr>
              </thead>
              <tbody>
                {(data.staffDebts ?? []).map((e) => (
                  <tr key={e.id} className="border-t border-(--line)">
                    <td className="py-2">{formatDateTr(e.date)}</td>
                    <td className="py-2">{e.partyName || "—"}</td>
                    <td className="py-2">
                      {e.description || "—"}
                      {e.isOpening ? (
                        <span className="ml-1 text-xs text-(--muted)">
                          (açılış)
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2">{formatEur(e.total)}</td>
                    <td className="py-2">{formatEur(e.paid)}</td>
                    <td className="py-2 font-medium">
                      {formatEur(e.remaining)}
                    </td>
                    <td className="py-2">
                      {e.isOpening ? (
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            className={`${btnGhost} px-2 py-1 text-xs`}
                            disabled={busy}
                            onClick={() => startEditExpense(e)}
                          >
                            Düzenle
                          </button>
                          <button
                            type="button"
                            className={`${btnGhost} px-2 py-1 text-xs text-red-700`}
                            disabled={busy}
                            onClick={() =>
                              removeOpening(
                                e.id,
                                "expense",
                                e.partyName || e.category,
                                e.paid
                              )
                            }
                          >
                            Sil
                          </button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {!(data.staffDebts ?? []).length ? (
                  <tr>
                    <td colSpan={7} className="py-4 text-(--muted)">
                      Açık personel borcu yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </Panel>

          <Panel className="overflow-x-auto">
            <h3 className="mb-2 rounded-md bg-[#1d4e89] px-3 py-1.5 text-sm font-semibold text-white">
              Personel maaşları
            </h3>
            <table className="w-full text-left text-sm">
              <thead className="tone-blue">
                <tr>
                  <th className="pb-2 font-medium">Personel</th>
                  <th className="pb-2 font-medium">Aylık maaş</th>
                </tr>
              </thead>
              <tbody>
                {data.salaries.map((s) => (
                  <tr key={s.id} className="border-t border-(--line)">
                    <td className="py-2">{s.partyName}</td>
                    <td className="py-2 font-medium">
                      {formatEur(s.amount)}
                    </td>
                  </tr>
                ))}
                {!data.salaries.length ? (
                  <tr>
                    <td colSpan={2} className="py-4 text-(--muted)">
                      Personel kaydı yok.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </Panel>

          <Panel className="overflow-x-auto">
            <h3 className="mb-2 rounded-md bg-[#1d4e89] px-3 py-1.5 text-sm font-semibold text-white">
              Tüm kalemler
            </h3>
            <table className="w-full min-w-140 text-left text-sm">
              <thead className="tone-blue">
                <tr>
                  <th className="pb-2 font-medium">Tarih</th>
                  <th className="pb-2 font-medium">Tür</th>
                  <th className="pb-2 font-medium">Ad / kategori</th>
                  <th className="pb-2 font-medium">Detay</th>
                  <th className="pb-2 font-medium">Tutar</th>
                  <th className="pb-2 font-medium">Not</th>
                </tr>
              </thead>
              <tbody>
                {data.allItems.map((row) => (
                  <tr
                    key={`${row.source}-${row.id}`}
                    className="border-t border-(--line)"
                  >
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
                      Açık borç yok.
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
  supplier: { bar: "#1f6b4a", soft: "#e7f3ec", ink: "#143d2b" },
  person: { bar: "#9a6412", soft: "#fbf3df", ink: "#5c3b08" },
  staff: { bar: "#1d4e89", soft: "#e7f0f8", ink: "#163a66" },
  expense: { bar: "#6b3a4e", soft: "#f7eef2", ink: "#4a2433" },
} as const;

function DebtsPrint({ data }: { data: DebtsPayload }) {
  const expenseGroups = new Map<string, ExpenseDebt[]>();
  for (const row of data.expenseDebts) {
    const key = upperTr(row.category || "diğer");
    const list = expenseGroups.get(key) ?? [];
    list.push(row);
    expenseGroups.set(key, list);
  }
  const groups = Array.from(expenseGroups.entries()).sort((a, b) =>
    a[0].localeCompare(b[0], "tr")
  );
  const chips = [
    { label: "Tedarikçi", value: data.totals.supplierOpen, tone: PRINT_TONES.supplier },
    { label: "Şahıs", value: data.totals.personOpen ?? 0, tone: PRINT_TONES.person },
    { label: "Personel", value: data.totals.staffOpen ?? 0, tone: PRINT_TONES.staff },
    { label: "Sabit gider", value: data.totals.expenseOpen, tone: PRINT_TONES.expense },
  ];

  return (
    <div className="hidden print:block">
      <div className="mb-3 flex items-end justify-between border-b-2 border-[#1f6b4a] pb-2">
        <div>
          <p className="text-[10px] font-medium tracking-[0.14em] text-[#1f6b4a]">
            SMYRNI
          </p>
          <h1 className="text-lg leading-tight font-semibold">Borçlar</h1>
          <p className="text-xs text-[#5a6a60]">
            Güncel açık borç · {new Date().toLocaleDateString("tr-TR")}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[10px] tracking-wide text-[#5a6a60]">TOPLAM</p>
          <p className="text-lg font-semibold text-[#1f6b4a]">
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

      <PrintBalanceTable
        title="Tedarikçi"
        nameLabel="Tedarikçi"
        tone={PRINT_TONES.supplier}
        rows={data.supplierBalances}
        total={data.totals.supplierOpen}
      />
      <PrintBalanceTable
        title="Şahıs"
        nameLabel="Şahıs"
        tone={PRINT_TONES.person}
        rows={data.personBalances ?? []}
        total={data.totals.personOpen ?? 0}
      />
      <PrintBalanceTable
        title="Personel"
        nameLabel="Personel"
        tone={PRINT_TONES.staff}
        rows={data.staffBalances ?? []}
        total={data.totals.staffOpen ?? 0}
      />

      {groups.length ? (
        <section className="mt-4 break-inside-avoid">
          <PrintBand
            title="Sabit gider"
            total={data.totals.expenseOpen}
            tone={PRINT_TONES.expense}
          />
          <table className="w-full text-left text-[12px]">
            <tbody>
              {groups.map(([category, rows]) => {
                const sub = rows.reduce((s, r) => s + r.remaining, 0);
                return (
                  <CategoryBlock
                    key={category}
                    category={category}
                    subtotal={sub}
                  />
                );
              })}
            </tbody>
          </table>
        </section>
      ) : null}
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
      <h3 className="font-semibold tracking-wide">{upperTr(title)}</h3>
      <span className="font-semibold">{formatEur(total)}</span>
    </div>
  );
}

function PrintBand({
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
      className="mb-1 flex items-center justify-between rounded-sm px-2 py-1 text-[12px] text-white"
      style={{ background: tone.bar }}
    >
      <span className="font-semibold tracking-wide">{upperTr(title)}</span>
      <span className="font-semibold">{formatEur(total)}</span>
    </div>
  );
}

function CategoryBlock({
  category,
  subtotal,
}: {
  category: string;
  subtotal: number;
}) {
  return (
    <>
      <tr style={{ background: PRINT_TONES.expense.soft }}>
        <td className="px-2 py-1 text-[11px] font-semibold">{category}</td>
        <td className="px-2 py-1 text-right text-[11px] font-semibold">
          {formatEur(subtotal)}
        </td>
      </tr>
    </>
  );
}

function PrintBalanceTable({
  title,
  nameLabel,
  rows,
  total,
  tone,
}: {
  title: string;
  nameLabel: string;
  rows: SupplierBalance[];
  total: number;
  tone: { bar: string; soft: string; ink: string };
}) {
  if (!rows.length) return null;
  return (
    <section className="mt-4 break-inside-avoid">
      <PrintBand title={title} total={total} tone={tone} />
      <table className="w-full text-left text-[12px]">
        <thead>
          <tr style={{ background: tone.soft, color: tone.ink }}>
            <th className="px-2 py-1 font-medium">{nameLabel}</th>
            <th className="px-2 py-1 text-right font-medium">Kalan</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={r.partyName}
              style={{ background: i % 2 === 1 ? tone.soft : "white" }}
            >
              <td className="px-2 py-1 font-medium">{r.partyName}</td>
              <td className="px-2 py-1 text-right font-medium">
                {formatEur(r.remaining)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function SummaryCard({
  label,
  value,
  emphasize,
  className,
  tone,
}: {
  label: string;
  value: number;
  emphasize?: boolean;
  className?: string;
  tone?: { bar: string; soft: string; ink: string };
}) {
  return (
    <div
      className={`rounded-lg border px-3 py-3 ${className ?? ""} ${tone || emphasize ? "border-black" : "border-(--line) bg-(--panel)"}`}
      style={
        tone
          ? { background: tone.soft, color: tone.ink }
          : emphasize
            ? { background: "#1f6b4a", color: "white" }
            : undefined
      }
    >
      {tone ? (
        <div
          className="mb-1.5 h-1 w-8 rounded-full"
          style={{ background: tone.bar }}
        />
      ) : null}
      <div className={`text-xs ${tone || emphasize ? "opacity-80" : "text-(--muted)"}`}>
        {label}
      </div>
      <div className="mt-1 text-lg font-medium">{formatEur(value)}</div>
    </div>
  );
}
