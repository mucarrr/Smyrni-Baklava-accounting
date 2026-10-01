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

      <div className="mb-4 hidden print:block">
        <h1 className="text-xl font-semibold">Smyrni — Borçlar</h1>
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
                    {c}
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
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <SummaryCard
              label="Tedarikçi açık borç"
              value={data.totals.supplierOpen}
            />
            <SummaryCard
              label="Şahıs açık borç"
              value={data.totals.personOpen ?? 0}
            />
            <SummaryCard
              label="Personel açık borç"
              value={data.totals.staffOpen ?? 0}
            />
            <SummaryCard
              label="Sabit gider açık borç"
              value={data.totals.expenseOpen}
            />
            <SummaryCard
              label="Aylık maaş (cari)"
              value={data.totals.salaryMonthly}
            />
            <SummaryCard
              label="Toplam açık borç"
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

          <Panel className="overflow-x-auto print:border print:p-2">
            <h3 className="mb-2 text-sm font-medium">
              Tedarikçi açık faturalar / açılış
            </h3>
            <table className="w-full min-w-140 text-left text-sm">
              <thead className="text-(--muted)">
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

          {data.supplierBalances.length ? (
            <Panel className="overflow-x-auto print:border print:p-2">
              <h3 className="mb-2 text-sm font-medium">
                Tedarikçi bakiyeleri
              </h3>
              <table className="w-full text-left text-sm">
                <thead className="text-(--muted)">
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

          <Panel className="overflow-x-auto print:border print:p-2">
            <h3 className="mb-2 text-sm font-medium">
              Şahıs açık borçlar / açılış
            </h3>
            <table className="w-full min-w-140 text-left text-sm">
              <thead className="text-(--muted)">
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

          {(data.personBalances ?? []).length ? (
            <Panel className="overflow-x-auto print:border print:p-2">
              <h3 className="mb-2 text-sm font-medium">Şahıs bakiyeleri</h3>
              <table className="w-full text-left text-sm">
                <thead className="text-(--muted)">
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

          <Panel className="overflow-x-auto print:border print:p-2">
            <h3 className="mb-2 text-sm font-medium">
              Sabit gider açık borçlar
            </h3>
            <table className="w-full min-w-140 text-left text-sm">
              <thead className="text-(--muted)">
                <tr>
                  <th className="pb-2 font-medium">Tarih</th>
                  <th className="pb-2 font-medium">Kategori</th>
                  <th className="pb-2 font-medium">Açıklama</th>
                  <th className="pb-2 font-medium">Borç</th>
                  <th className="pb-2 font-medium">Ödenen</th>
                  <th className="pb-2 font-medium">Kalan</th>
                  <th className="pb-2 font-medium print:hidden w-28" />
                </tr>
              </thead>
              <tbody>
                {data.expenseDebts.map((e) => (
                  <tr key={e.id} className="border-t border-(--line)">
                    <td className="py-2">{formatDateTr(e.date)}</td>
                    <td className="py-2">
                      {e.category}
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
                    <td className="py-2 print:hidden">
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

          <Panel className="overflow-x-auto print:border print:p-2">
            <h3 className="mb-2 text-sm font-medium">
              Personel açık borçlar / açılış
            </h3>
            <table className="w-full min-w-140 text-left text-sm">
              <thead className="text-(--muted)">
                <tr>
                  <th className="pb-2 font-medium">Tarih</th>
                  <th className="pb-2 font-medium">Personel</th>
                  <th className="pb-2 font-medium">Detay</th>
                  <th className="pb-2 font-medium">Borç</th>
                  <th className="pb-2 font-medium">Ödenen</th>
                  <th className="pb-2 font-medium">Kalan</th>
                  <th className="pb-2 font-medium print:hidden w-28" />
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
                    <td className="py-2 print:hidden">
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

          {(data.staffBalances ?? []).length ? (
            <Panel className="overflow-x-auto print:border print:p-2">
              <h3 className="mb-2 text-sm font-medium">
                Personel bakiyeleri
              </h3>
              <table className="w-full text-left text-sm">
                <thead className="text-(--muted)">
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

          <Panel className="overflow-x-auto print:border print:p-2">
            <h3 className="mb-2 text-sm font-medium">Personel maaşları</h3>
            <table className="w-full text-left text-sm">
              <thead className="text-(--muted)">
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
