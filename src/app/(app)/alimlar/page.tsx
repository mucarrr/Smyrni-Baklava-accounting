"use client";

import { useEffect, useMemo, useState } from "react";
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
  dateInputToIso,
  formatDateTr,
  toDateInputValue,
} from "@/lib/utils";
import { grossFromNet, roundMoney, vatAmount } from "@/lib/vat";

type Party = { _id: string; name: string; type: string; code?: string };
type Material = {
  _id: string;
  name: string;
  code?: string;
  unit: string;
  vatRate: number;
};

type PurchaseLine = {
  materialId?:
    | string
    | { _id?: string; name?: string; unit?: string; code?: string };
  qty?: number;
  unitPriceNet?: number;
  vatRate?: number;
  expiryDate?: string;
};

type PurchaseRow = {
  _id: string;
  date: string;
  invoiceNo?: string;
  totalGross: number;
  paidAmount: number;
  isOpening?: boolean;
  note?: string;
  payMethod?: string | null;
  payMethods?: string[];
  paidCash?: number;
  paidBank?: number;
  partyId?: { _id?: string; name: string };
  lines?: PurchaseLine[];
};

function formatPayMethods(p: PurchaseRow): string {
  if (!(p.paidAmount > 0.0001)) return "—";
  const cash = roundMoney(p.paidCash ?? 0);
  const bank = roundMoney(p.paidBank ?? 0);
  const parts: string[] = [];
  if (cash > 0.0001) parts.push(`Nakit ${formatEur(cash)}`);
  if (bank > 0.0001) parts.push(`Banka ${formatEur(bank)}`);
  if (parts.length) return parts.join(" · ");
  return "—";
}

function lineMaterialId(line?: PurchaseLine): string {
  if (!line?.materialId) return "";
  if (typeof line.materialId === "string") return line.materialId;
  return line.materialId._id ? String(line.materialId._id) : "";
}

export default function AlimlarPage() {
  const [suppliers, setSuppliers] = useState<Party[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingOpening, setEditingOpening] = useState(false);
  const [partyId, setPartyId] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [qty, setQty] = useState("");
  const [unitPriceNet, setUnitPriceNet] = useState("");
  const [vatRate, setVatRate] = useState(0.13);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [paidAmount, setPaidAmount] = useState("0");
  const [openingAmount, setOpeningAmount] = useState("");
  const [openingNote, setOpeningNote] = useState("");
  const [paidCash, setPaidCash] = useState("");
  const [paidBank, setPaidBank] = useState("");
  const [createPayMethod, setCreatePayMethod] = useState("bank");
  const [date, setDate] = useState(todayInputValue());
  const [expiryDate, setExpiryDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [msgError, setMsgError] = useState(false);

  const [payPurchaseId, setPayPurchaseId] = useState("");
  const [payDate, setPayDate] = useState(todayInputValue());
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("bank");
  const [payBusy, setPayBusy] = useState(false);

  async function load() {
    const [p, m, pu] = await Promise.all([
      fetch("/api/parties?type=supplier").then((r) => r.json()),
      fetch("/api/materials").then((r) => r.json()),
      fetch("/api/purchases").then((r) => r.json()),
    ]);
    setSuppliers(p);
    setMaterials(m);
    setPurchases(pu);
  }

  useEffect(() => {
    load();
  }, []);

  const preview = useMemo(() => {
    const q = Number(qty);
    const net = Number(unitPriceNet);
    if (!(q > 0) || !(net >= 0) || Number.isNaN(q) || Number.isNaN(net)) {
      return null;
    }
    const lineNet = roundMoney(q * net);
    const lineVat = roundMoney(vatAmount(lineNet, vatRate));
    const totalGross = roundMoney(lineNet + lineVat);
    const paid = Math.max(0, Number(paidAmount) || 0);
    return {
      lineNet,
      lineVat,
      totalGross,
      paid,
      remaining: roundMoney(totalGross - paid),
      unitGross: grossFromNet(net, vatRate),
    };
  }, [qty, unitPriceNet, vatRate, paidAmount]);

  const openPurchases = useMemo(
    () =>
      purchases.filter(
        (p) => roundMoney((p.totalGross ?? 0) - (p.paidAmount ?? 0)) > 0.0001
      ),
    [purchases]
  );

  const selectedPayPurchase = useMemo(
    () => openPurchases.find((p) => p._id === payPurchaseId) ?? null,
    [openPurchases, payPurchaseId]
  );

  const selectedRemaining = selectedPayPurchase
    ? roundMoney(
        selectedPayPurchase.totalGross - selectedPayPurchase.paidAmount
      )
    : 0;

  const supplierBalances = useMemo(() => {
    const map = new Map<
      string,
      { name: string; totalGross: number; paidAmount: number }
    >();
    for (const p of purchases) {
      const id =
        typeof p.partyId === "object" && p.partyId?._id
          ? String(p.partyId._id)
          : p.partyId?.name || p._id;
      const name = p.partyId?.name ?? "—";
      const cur = map.get(id) ?? { name, totalGross: 0, paidAmount: 0 };
      cur.totalGross += p.totalGross ?? 0;
      cur.paidAmount += p.paidAmount ?? 0;
      map.set(id, cur);
    }
    return Array.from(map.values())
      .map((x) => ({
        ...x,
        remaining: roundMoney(x.totalGross - x.paidAmount),
        totalGross: roundMoney(x.totalGross),
        paidAmount: roundMoney(x.paidAmount),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "tr"));
  }, [purchases]);

  const remainingBalances = useMemo(
    () => supplierBalances.filter((s) => s.remaining > 0.0001),
    [supplierBalances]
  );

  const remainingTotal = useMemo(
    () => roundMoney(remainingBalances.reduce((s, x) => s + x.remaining, 0)),
    [remainingBalances]
  );

  function resetForm() {
    setEditingId(null);
    setEditingOpening(false);
    setPartyId("");
    setMaterialId("");
    setQty("");
    setUnitPriceNet("");
    setVatRate(0.13);
    setInvoiceNo("");
    setPaidAmount("0");
    setOpeningAmount("");
    setOpeningNote("");
    setPaidCash("");
    setPaidBank("");
    setCreatePayMethod("bank");
    setDate(todayInputValue());
    setExpiryDate("");
  }

  function startEdit(p: PurchaseRow) {
    setEditingId(p._id);
    setPartyId(p.partyId?._id ? String(p.partyId._id) : "");
    setDate(toDateInputValue(p.date));
    setPaidAmount(String(p.paidAmount ?? 0));
    const cash = roundMoney(p.paidCash ?? 0);
    const bank = roundMoney(p.paidBank ?? 0);
    if (cash > 0.0001 || bank > 0.0001) {
      setPaidCash(cash > 0 ? String(cash) : "");
      setPaidBank(bank > 0 ? String(bank) : "");
    } else if ((p.paidAmount ?? 0) > 0.0001) {
      setPaidCash(String(p.paidAmount));
      setPaidBank("");
    } else {
      setPaidCash("");
      setPaidBank("");
    }
    setMsg("");
    setMsgError(false);

    if (p.isOpening) {
      setEditingOpening(true);
      setOpeningAmount(String(p.totalGross ?? 0));
      setOpeningNote(p.note || "");
      setInvoiceNo("");
      setMaterialId("");
      setQty("");
      setUnitPriceNet("");
      setExpiryDate("");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    setEditingOpening(false);
    const line = p.lines?.[0];
    const mid = lineMaterialId(line);
    setInvoiceNo(p.invoiceNo || "");
    setMaterialId(mid);
    setQty(line?.qty != null ? String(line.qty) : "");
    setUnitPriceNet(
      line?.unitPriceNet != null ? String(line.unitPriceNet) : ""
    );
    setVatRate(
      line?.vatRate === 0 || line?.vatRate === 0.13 || line?.vatRate === 0.24
        ? line.vatRate
        : 0.13
    );
    setExpiryDate(line?.expiryDate ? toDateInputValue(line.expiryDate) : "");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function removePurchase(p: PurchaseRow) {
    if (p.isOpening) {
      if (
        !confirm(
          `${formatDateTr(p.date)} · ${p.partyId?.name ?? "—"} açılış borcu silinsin mi?${
            (p.paidAmount ?? 0) > 0 ? " Ödemeler de silinir." : ""
          }`
        )
      ) {
        return;
      }
      setBusy(true);
      const res = await fetch(
        `/api/debts/opening/${p._id}?source=purchase`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      setBusy(false);
      if (!res.ok) {
        setMsgError(true);
        setMsg(typeof data.error === "string" ? data.error : "Silinemedi");
        return;
      }
      setMsgError(false);
      setMsg("Açılış borcu silindi");
      if (editingId === p._id) resetForm();
      if (payPurchaseId === p._id) setPayPurchaseId("");
      load();
      return;
    }

    if (
      !confirm(
        `${formatDateTr(p.date)} · ${p.partyId?.name ?? "—"} · ${
          p.invoiceNo || "faturasız"
        } silinsin mi?\nStok girişi geri alınır, ödemeler silinir.`
      )
    ) {
      return;
    }
    setBusy(true);
    const res = await fetch(`/api/purchases/${p._id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(typeof data.error === "string" ? data.error : "Silinemedi");
      return;
    }
    setMsgError(false);
    setMsg("Alım silindi — stok geri alındı");
    if (editingId === p._id) resetForm();
    if (payPurchaseId === p._id) setPayPurchaseId("");
    load();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!partyId) {
      setMsgError(true);
      setMsg("Tedarikçi seçimi zorunlu");
      return;
    }
    if (!date.trim()) {
      setMsgError(true);
      setMsg("Tarih zorunlu");
      return;
    }

    if (editingId && editingOpening) {
      const amt = Number(openingAmount);
      if (!(amt > 0)) {
        setMsgError(true);
        setMsg("Tutar zorunlu");
        return;
      }
      const cash = Math.max(0, Number(paidCash) || 0);
      const bank = Math.max(0, Number(paidBank) || 0);
      const paid = roundMoney(cash + bank);
      if (paid > amt + 0.0001) {
        setMsgError(true);
        setMsg("Ödenen tutar (nakit+banka) borçtan büyük olamaz");
        return;
      }
      setBusy(true);
      const res = await fetch(`/api/debts/opening/${editingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "purchase",
          partyId,
          date: dateInputToIso(date),
          amount: amt,
          note: openingNote.trim() || undefined,
          paidCash: cash,
          paidBank: bank,
        }),
      });
      const data = await res.json().catch(() => ({}));
      setBusy(false);
      if (!res.ok) {
        setMsgError(true);
        setMsg(
          typeof data.error === "string" ? data.error : "Güncellenemedi"
        );
        return;
      }
      setMsgError(false);
      setMsg("Açılış borcu güncellendi");
      resetForm();
      load();
      return;
    }

    if (!materialId) {
      setMsgError(true);
      setMsg("Hammadde seç");
      return;
    }
    const q = Number(qty);
    const net = Number(unitPriceNet);
    if (!(q > 0) || Number.isNaN(q)) {
      setMsgError(true);
      setMsg("Miktar zorunlu");
      return;
    }
    if (!(net >= 0) || Number.isNaN(net)) {
      setMsgError(true);
      setMsg("Birim fiyat zorunlu");
      return;
    }

    const lines = [
      {
        materialId,
        qty: q,
        unitPriceNet: net,
        vatRate,
        expiryDate: expiryDate.trim()
          ? dateInputToIso(expiryDate)
          : undefined,
      },
    ];

    setBusy(true);
    if (editingId) {
      const cash = Math.max(0, Number(paidCash) || 0);
      const bank = Math.max(0, Number(paidBank) || 0);
      const paid = roundMoney(cash + bank);
      const previewGross = roundMoney(q * net + vatAmount(q * net, vatRate));
      if (paid > previewGross + 0.0001) {
        setBusy(false);
        setMsgError(true);
        setMsg("Ödenen (nakit+banka) yeni faturadan büyük olamaz");
        return;
      }
      const res = await fetch(`/api/purchases/${editingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          partyId,
          date: dateInputToIso(date),
          invoiceNo: invoiceNo.trim(),
          lines,
          paidCash: cash,
          paidBank: bank,
        }),
      });
      const data = await res.json();
      setBusy(false);
      if (!res.ok) {
        setMsgError(true);
        setMsg(
          typeof data.error === "string" ? data.error : "Güncellenemedi"
        );
        return;
      }
      setMsgError(false);
      setMsg("Alım güncellendi");
      resetForm();
      load();
      return;
    }

    const res = await fetch("/api/purchases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        partyId,
        date: dateInputToIso(date),
        invoiceNo: invoiceNo.trim(),
        paidAmount: Number(paidAmount || 0),
        paymentMethod:
          Number(paidAmount || 0) > 0 ? createPayMethod : undefined,
        lines,
      }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(
        typeof data.error === "string" ? data.error : "Alım kaydedilemedi"
      );
      return;
    }
    setMsgError(false);
    setMsg("Alım kaydedildi — stok listesine eklendi");
    resetForm();
    load();
  }

  async function submitPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payPurchaseId) {
      setMsgError(true);
      setMsg("Ödeme için fatura seç");
      return;
    }
    const amount = Number(payAmount);
    if (!(amount > 0)) {
      setMsgError(true);
      setMsg("Ödeme tutarı zorunlu");
      return;
    }
    if (amount > selectedRemaining + 0.0001) {
      setMsgError(true);
      setMsg(`Kalan borçtan fazla olamaz (${formatEur(selectedRemaining)})`);
      return;
    }
    setPayBusy(true);
    const res = await fetch(`/api/purchases/${payPurchaseId}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amount,
        date: dateInputToIso(payDate),
        method: payMethod,
      }),
    });
    const data = await res.json();
    setPayBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(typeof data.error === "string" ? data.error : "Ödeme kaydedilemedi");
      return;
    }
    setMsgError(false);
    setMsg("Ödeme kaydedildi");
    setPayAmount("");
    setPayDate(todayInputValue());
    setPayMethod("bank");
    const updated = data.purchase as PurchaseRow | undefined;
    if (updated && roundMoney(updated.totalGross - updated.paidAmount) <= 0.0001) {
      setPayPurchaseId("");
    }
    load();
  }

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Alımlar"
          description="Tedarikçi faturası → stok girişi + cari borç. Son alım fiyatı yazılır."
          actions={
            <button
              type="button"
              className={btnGhost}
              disabled={!remainingBalances.length}
              onClick={() => window.print()}
            >
              Tedarikçi bakiyeleri çıktısı
            </button>
          }
        />
        {msg ? (
          <p
            className={`mb-3 text-sm ${msgError ? "text-red-700" : "text-(--accent)"}`}
          >
            {msg}
          </p>
        ) : null}

        <Panel className="mb-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium">
              {editingId
                ? editingOpening
                  ? "Açılış borcu düzenle"
                  : "Alım düzenle"
                : "Yeni alım"}
            </h3>
            {editingId ? (
              <button
                type="button"
                className={btnGhost}
                onClick={() => {
                  resetForm();
                  setMsg("");
                }}
              >
                Vazgeç
              </button>
            ) : null}
          </div>
          <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
            <Field label="Tedarikçi">
              <select
                className={inputClass}
                value={partyId}
                onChange={(e) => setPartyId(e.target.value)}
                required
              >
                <option value="">Seç</option>
                {suppliers.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name}
                  </option>
                ))}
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

            {editingOpening ? (
              <>
                <Field label="Borç tutarı (EUR)">
                  <input
                    className={inputClass}
                    type="number"
                    step="any"
                    min="0"
                    value={openingAmount}
                    onChange={(e) => setOpeningAmount(e.target.value)}
                    required
                  />
                </Field>
                <Field label="Nakit ödenen">
                  <input
                    className={inputClass}
                    type="number"
                    step="any"
                    min="0"
                    value={paidCash}
                    onChange={(e) => setPaidCash(e.target.value)}
                    placeholder="0"
                  />
                </Field>
                <Field label="Banka ödenen">
                  <input
                    className={inputClass}
                    type="number"
                    step="any"
                    min="0"
                    value={paidBank}
                    onChange={(e) => setPaidBank(e.target.value)}
                    placeholder="0"
                  />
                </Field>
                <Field label="Not">
                  <input
                    className={inputClass}
                    value={openingNote}
                    onChange={(e) => setOpeningNote(e.target.value)}
                    placeholder="Açılış borcu"
                  />
                </Field>
                <p className="md:col-span-2 text-sm text-(--muted)">
                  Stoksuz kayıt. Toplam ödenen:{" "}
                  {formatEur(
                    roundMoney(
                      (Number(paidCash) || 0) + (Number(paidBank) || 0)
                    )
                  )}{" "}
                  · kalan{" "}
                  {formatEur(
                    roundMoney(
                      (Number(openingAmount) || 0) -
                        ((Number(paidCash) || 0) + (Number(paidBank) || 0))
                    )
                  )}
                </p>
              </>
            ) : (
              <>
                <Field label="Fatura no">
                  <input
                    className={inputClass}
                    value={invoiceNo}
                    onChange={(e) => setInvoiceNo(e.target.value)}
                    placeholder="örn. AF-2026-01"
                  />
                </Field>
                <Field label="Son kullanma (SKT)">
                  <input
                    className={inputClass}
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                  />
                </Field>
                <Field label="Hammadde">
                  <select
                    className={inputClass}
                    value={materialId}
                    onChange={(e) => {
                      setMaterialId(e.target.value);
                      const m = materials.find((x) => x._id === e.target.value);
                      if (m) setVatRate(m.vatRate);
                    }}
                    required
                  >
                    <option value="">Seç</option>
                    {materials.map((m) => (
                      <option key={m._id} value={m._id}>
                        {m.code?.trim()
                          ? `${m.name} — ${m.code.trim()} (${m.unit})`
                          : `${m.name} (${m.unit})`}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="KDV">
                  <select
                    className={inputClass}
                    value={vatRate}
                    onChange={(e) => setVatRate(Number(e.target.value))}
                  >
                    <option value={0.13}>%13</option>
                    <option value={0.24}>%24</option>
                    <option value={0}>%0</option>
                  </select>
                </Field>
                <Field label="Miktar">
                  <input
                    className={inputClass}
                    type="number"
                    step="any"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    required
                  />
                </Field>
                <Field label="Birim fiyat net (EUR)">
                  <input
                    className={inputClass}
                    type="number"
                    step="any"
                    value={unitPriceNet}
                    onChange={(e) => setUnitPriceNet(e.target.value)}
                    required
                  />
                </Field>
                {!editingId ? (
                  <>
                    <Field label="Ödenen (şimdi)">
                      <input
                        className={inputClass}
                        type="number"
                        step="any"
                        min="0"
                        value={paidAmount}
                        onChange={(e) => setPaidAmount(e.target.value)}
                      />
                    </Field>
                    <Field label="Ödeme yöntemi">
                      <select
                        className={inputClass}
                        value={createPayMethod}
                        onChange={(e) => setCreatePayMethod(e.target.value)}
                        disabled={!(Number(paidAmount) > 0)}
                      >
                        <option value="bank">Banka</option>
                        <option value="cash">Nakit</option>
                      </select>
                    </Field>
                  </>
                ) : (
                  <>
                    <Field label="Nakit ödenen">
                      <input
                        className={inputClass}
                        type="number"
                        step="any"
                        min="0"
                        value={paidCash}
                        onChange={(e) => setPaidCash(e.target.value)}
                        placeholder="0"
                      />
                    </Field>
                    <Field label="Banka ödenen">
                      <input
                        className={inputClass}
                        type="number"
                        step="any"
                        min="0"
                        value={paidBank}
                        onChange={(e) => setPaidBank(e.target.value)}
                        placeholder="0"
                      />
                    </Field>
                  </>
                )}

                {preview ? (
                  <div className="md:col-span-2 rounded border border-(--line) bg-(--bg) px-3 py-2 text-sm">
                    <div className="grid gap-1 sm:grid-cols-3">
                      <div>
                        <span className="text-(--muted)">Toplam borç: </span>
                        <span className="font-medium">
                          {formatEur(preview.totalGross)}
                        </span>
                        <span className="ml-1 text-xs text-(--muted)">
                          (net {formatEur(preview.lineNet)} + KDV{" "}
                          {formatEur(preview.lineVat)})
                        </span>
                      </div>
                      <div>
                        <span className="text-(--muted)">Ödenen: </span>
                        <span className="font-medium">
                          {formatEur(
                            editingId
                              ? roundMoney(
                                  (Number(paidCash) || 0) +
                                    (Number(paidBank) || 0)
                                )
                              : preview.paid
                          )}
                        </span>
                      </div>
                      <div>
                        <span className="text-(--muted)">Kalan: </span>
                        <span className="font-medium">
                          {formatEur(
                            editingId
                              ? roundMoney(
                                  preview.totalGross -
                                    ((Number(paidCash) || 0) +
                                      (Number(paidBank) || 0))
                                )
                              : preview.remaining
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : null}

                {editingId ? (
                  <p className="md:col-span-2 text-sm text-(--muted)">
                    Nakit ve banka tutarlarını ayrı düzenleyebilirsin. Toplam
                    ödenen:{" "}
                    {formatEur(
                      roundMoney(
                        (Number(paidCash) || 0) + (Number(paidBank) || 0)
                      )
                    )}
                    . Stok bu alımdan kullanıldıysa miktar düşürülemez.
                  </p>
                ) : null}
              </>
            )}

            <div className="flex items-end gap-2">
              <button className={btnPrimary} type="submit" disabled={busy}>
                {editingId
                  ? editingOpening
                    ? "Açılışı güncelle"
                    : "Güncelle"
                  : "Alımı kaydet"}
              </button>
            </div>
          </form>
        </Panel>

        <Panel className="mb-4">
          <h3 className="mb-3 font-medium">Ödeme</h3>
          <p className="mb-3 text-sm text-(--muted)">
            Kalan borçlu faturalara ve açılış borçlarına tarih, tutar ve ödeme
            yöntemi gir.
          </p>
          {openPurchases.length ? (
            <form
              onSubmit={submitPayment}
              className="grid gap-3 md:grid-cols-2 lg:grid-cols-5"
            >
              <Field label="Fatura">
                <select
                  className={inputClass}
                  value={payPurchaseId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setPayPurchaseId(id);
                    const p = openPurchases.find((x) => x._id === id);
                    if (p) {
                      setPayAmount(
                        String(roundMoney(p.totalGross - p.paidAmount))
                      );
                    } else {
                      setPayAmount("");
                    }
                  }}
                  required
                >
                  <option value="">Seç</option>
                  {openPurchases.map((p) => {
                    const rem = roundMoney(p.totalGross - p.paidAmount);
                    const label = p.isOpening
                      ? "açılış borcu"
                      : p.invoiceNo || "faturasız";
                    return (
                      <option key={p._id} value={p._id}>
                        {formatDateTr(p.date)} · {p.partyId?.name ?? "—"} ·{" "}
                        {label} · kalan {formatEur(rem)}
                      </option>
                    );
                  })}
                </select>
              </Field>
              <Field label="Ödeme tarihi">
                <input
                  className={inputClass}
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  required
                />
              </Field>
              <Field
                label={
                  selectedPayPurchase
                    ? `Tutar (kalan ${formatEur(selectedRemaining)})`
                    : "Tutar"
                }
              >
                <input
                  className={inputClass}
                  type="number"
                  step="any"
                  min="0"
                  max={selectedRemaining || undefined}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  required
                />
              </Field>
              <Field label="Ödeme yöntemi">
                <select
                  className={inputClass}
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                >
                  <option value="bank">Banka</option>
                  <option value="cash">Nakit</option>
                </select>
              </Field>
              <div className="flex items-end">
                <button
                  className={btnPrimary}
                  type="submit"
                  disabled={payBusy || !payPurchaseId}
                >
                  Ödemeyi kaydet
                </button>
              </div>
            </form>
          ) : (
            <p className="text-sm text-(--muted)">Açık borçlu fatura yok.</p>
          )}
        </Panel>
      </div>

      <div className="hidden print:block mb-4">
        <h1 className="text-xl font-semibold">
          Symrni — Tedarikçi kalan bakiyeleri
        </h1>
        <p className="mt-1 text-sm">
          {new Date().toLocaleDateString("tr-TR")}
        </p>
      </div>

      {supplierBalances.length ? (
        <Panel className="mb-4 overflow-x-auto print:border print:p-2">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 print:hidden">
            <h3 className="text-sm font-medium">Tedarikçi bakiyeleri</h3>
            <button
              type="button"
              className={btnGhost}
              disabled={!remainingBalances.length}
              onClick={() => window.print()}
              title="Kalan bakiyeleri yazdır"
            >
              Yazdır / PDF
            </button>
          </div>
          <h3 className="mb-2 hidden text-sm font-medium print:block">
            Kalan bakiyesi olan tedarikçiler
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
              {supplierBalances.map((s) => (
                <tr
                  key={s.name}
                  className={`border-t border-(--line) ${s.remaining <= 0.0001 ? "print:hidden" : ""}`}
                >
                  <td className="py-2">{s.name}</td>
                  <td className="py-2">{formatEur(s.totalGross)}</td>
                  <td className="py-2">{formatEur(s.paidAmount)}</td>
                  <td className="py-2 font-medium">
                    {formatEur(s.remaining)}
                  </td>
                </tr>
              ))}
            </tbody>
            {remainingBalances.length ? (
              <tfoot className="hidden print:table-footer-group">
                <tr className="border-t border-(--line) font-medium">
                  <td className="py-2" colSpan={3}>
                    Toplam kalan
                  </td>
                  <td className="py-2">{formatEur(remainingTotal)}</td>
                </tr>
              </tfoot>
            ) : null}
          </table>
        </Panel>
      ) : null}

      <div className="print:hidden">
        <Panel className="overflow-x-auto">
          <h3 className="mb-2 text-sm font-medium">Alım faturaları</h3>
          <table className="w-full min-w-140 text-left text-sm">
            <thead className="text-(--muted)">
              <tr>
                <th className="pb-2 font-medium">Tarih</th>
                <th className="pb-2 font-medium">Tedarikçi</th>
                <th className="pb-2 font-medium">Fatura no</th>
                <th className="pb-2 font-medium">SKT</th>
                <th className="pb-2 font-medium">Toplam borç</th>
                <th className="pb-2 font-medium">Ödenen</th>
                <th className="pb-2 font-medium">Yöntem</th>
                <th className="pb-2 font-medium">Kalan</th>
                <th className="pb-2 font-medium">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {purchases.map((p) => {
                const skt = p.lines?.[0]?.expiryDate;
                return (
                  <tr key={p._id} className="border-t border-(--line)">
                    <td className="py-2">{formatDateTr(p.date)}</td>
                    <td className="py-2">{p.partyId?.name ?? "—"}</td>
                    <td className="py-2">
                      {p.isOpening ? (
                        <span className="text-(--muted)">Açılış borcu</span>
                      ) : (
                        p.invoiceNo || "—"
                      )}
                    </td>
                    <td className="py-2">
                      {skt ? formatDateTr(skt) : "—"}
                    </td>
                    <td className="py-2">{formatEur(p.totalGross)}</td>
                    <td className="py-2">{formatEur(p.paidAmount)}</td>
                    <td className="py-2">{formatPayMethods(p)}</td>
                    <td className="py-2 font-medium">
                      {formatEur(p.totalGross - p.paidAmount)}
                    </td>
                    <td className="py-2">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={btnGhost}
                          disabled={busy}
                          onClick={() => startEdit(p)}
                        >
                          Düzenle
                        </button>
                        <button
                          type="button"
                          className={btnGhost}
                          disabled={busy}
                          onClick={() => removePurchase(p)}
                        >
                          Sil
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!purchases.length ? (
                <tr>
                  <td colSpan={9} className="py-4 text-(--muted)">
                    Henüz alım yok.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Panel>
      </div>
    </div>
  );
}
