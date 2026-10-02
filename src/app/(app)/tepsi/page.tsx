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
  formatDateTr,
  todayInputValue,
  dateInputToIso,
  toDateInputValue,
} from "@/lib/utils";
import { roundMoney, grossFromNet } from "@/lib/vat";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useRegisterShare } from "@/components/share/ShareContext";
import { readJsonBody, jsonErrorMessage } from "@/lib/http";

type Party = {
  _id: string;
  name: string;
  type?: string;
  code?: string;
  saleCredit?: number;
};
type Product = {
  _id: string;
  name: string;
  unit: string;
  defaultSalePrice: number;
  vatRate?: number;
};
type SaleLine = {
  productId?:
    | string
    | { _id?: string; name?: string; unit?: string };
  qty: number;
  unitPrice: number;
  vatRate?: number;
};
type Sale = {
  _id: string;
  date: string;
  totalRevenue: number;
  paidAmount?: number;
  invoiced?: boolean;
  isOpening?: boolean;
  note?: string;
  lines?: SaleLine[];
  partyId?: { _id?: string; name: string; type?: string; code?: string } | string;
  lastPayment?: {
    date: string;
    amount: number;
    method: string;
  } | null;
};

type DraftLine = {
  productId: string;
  qty: string;
  unitPrice: string;
};

const TYPE_LABEL: Record<string, string> = {
  store: "Şube",
  wholesale: "Toptan",
  wholesale_teo: "Toptan TEO",
  person: "Şahıs",
};

const METHOD_LABEL: Record<string, string> = {
  cash: "Nakit",
  bank: "Banka",
};

function emptyLine(): DraftLine {
  return { productId: "", qty: "", unitPrice: "" };
}

function lineProductName(line: SaleLine): string {
  if (line.productId && typeof line.productId === "object") {
    return line.productId.name ?? "?";
  }
  return "?";
}

function lineProductId(line: SaleLine): string {
  if (line.productId && typeof line.productId === "object") {
    return String(line.productId._id ?? "");
  }
  return String(line.productId ?? "");
}

function salePartyId(s: Sale): string {
  if (s.partyId && typeof s.partyId === "object") {
    return String(s.partyId._id ?? "");
  }
  return String(s.partyId ?? "");
}

function salePartyName(s: Sale): string {
  if (s.partyId && typeof s.partyId === "object") {
    return s.partyId.name ?? "—";
  }
  return "—";
}

function salePartyType(s: Sale): string | undefined {
  if (s.partyId && typeof s.partyId === "object") return s.partyId.type;
  return undefined;
}

function saleIsInvoiced(s: Sale): boolean {
  if (typeof s.invoiced === "boolean") return s.invoiced;
  return (s.lines ?? []).some((l) => (l.vatRate ?? 0) > 0);
}

export default function TepsiPage() {
  const [parties, setParties] = useState<Party[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [partyId, setPartyId] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([emptyLine()]);
  const [date, setDate] = useState(todayInputValue());
  const [paidAmount, setPaidAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(todayInputValue());
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [consumeStock, setConsumeStock] = useState(false);
  const [invoiced, setInvoiced] = useState(true);
  const [msg, setMsg] = useState("");
  const [msgError, setMsgError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingOpeningId, setEditingOpeningId] = useState<string | null>(null);
  const [openingAmount, setOpeningAmount] = useState("");
  const [openingNote, setOpeningNote] = useState("");
  const [openingPaidAmount, setOpeningPaidAmount] = useState("");
  const [openingPayMethod, setOpeningPayMethod] = useState("cash");
  const [openingPayDate, setOpeningPayDate] = useState(todayInputValue());
  const [busyId, setBusyId] = useState<string | null>(null);

  const [paySaleId, setPaySaleId] = useState("");
  const [payDate, setPayDate] = useState(todayInputValue());
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("cash");
  const [payBusy, setPayBusy] = useState(false);
  const [partyPrices, setPartyPrices] = useState<Record<string, number>>({});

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

  const draftTotal = useMemo(() => {
    let net = 0;
    let gross = 0;
    for (const l of lines) {
      const qty = Number(l.qty);
      if (!(l.productId && qty > 0)) continue;
      const p = products.find((x) => x._id === l.productId);
      const price =
        l.unitPrice !== "" && !Number.isNaN(Number(l.unitPrice))
          ? Number(l.unitPrice)
          : partyPrices[l.productId] != null
            ? partyPrices[l.productId]
            : (p?.defaultSalePrice ?? 0);
      const vat = invoiced
        ? p?.vatRate === 0 || p?.vatRate === 0.24
          ? p.vatRate
          : 0.13
        : 0;
      const lineNet = roundMoney(qty * price);
      net += lineNet;
      gross += invoiced ? grossFromNet(lineNet, vat) : lineNet;
    }
    return {
      net: roundMoney(net),
      gross: roundMoney(gross),
    };
  }, [lines, products, invoiced, partyPrices]);

  const openSales = useMemo(
    () =>
      sales
        .map((s) => {
          const paid = roundMoney(s.paidAmount ?? 0);
          const remaining = roundMoney(s.totalRevenue - paid);
          return { ...s, paid, remaining };
        })
        .filter((s) => s.remaining > 0.0001),
    [sales]
  );

  const selectedPay = useMemo(
    () => openSales.find((s) => s._id === paySaleId) ?? null,
    [openSales, paySaleId]
  );

  const selectedPayAfm = useMemo(() => {
    if (!selectedPay) return "";
    if (selectedPay.partyId && typeof selectedPay.partyId === "object") {
      return (selectedPay.partyId.code || "").trim();
    }
    const id = salePartyId(selectedPay);
    return (parties.find((p) => p._id === id)?.code || "").trim();
  }, [selectedPay, parties]);

  async function load() {
    const [partiesRes, productsRes, salesRes] = await Promise.all([
      fetch("/api/parties?type=store,wholesale,wholesale_teo").then((r) =>
        readJsonBody(r)
      ),
      fetch("/api/products").then((r) => readJsonBody(r)),
      fetch("/api/sales").then((r) => readJsonBody(r)),
    ]);
    setParties(Array.isArray(partiesRes) ? partiesRes : []);
    const prodData = (productsRes ?? {}) as { products?: Product[] };
    setProducts(prodData.products ?? []);
    setSales(Array.isArray(salesRes) ? salesRes : []);
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!sales.length) return;
    const id = new URLSearchParams(window.location.search).get("duzenle");
    if (!id) return;
    const sale = sales.find((s) => s._id === id);
    if (!sale) return;
    startEdit(sale);
    window.history.replaceState(null, "", "/tepsi");
    // satış listesi gelince bir kez aç
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sales]);

  useEffect(() => {
    if (!partyId) {
      setPartyPrices({});
      return;
    }
    let cancelled = false;
    fetch(`/api/price-list?partyId=${encodeURIComponent(partyId)}`)
      .then((r) => readJsonBody(r))
      .then((json) => {
        if (cancelled) return;
        const map =
          json && typeof json === "object" && "prices" in json &&
          typeof json.prices === "object" && json.prices
            ? (json.prices as Record<string, number>)
            : {};
        setPartyPrices(map);
        setLines((rows) =>
          rows.map((row) => {
            if (!row.productId) return row;
            const remembered = map[row.productId];
            if (remembered == null) return row;
            return { ...row, unitPrice: String(remembered) };
          })
        );
      })
      .catch(() => {
        if (!cancelled) setPartyPrices({});
      });
    return () => {
      cancelled = true;
    };
  }, [partyId]);

  useRegisterShare(
    sales.length
      ? {
          title: "Smyrni — Günlük satışlar",
          text: [
            "*Smyrni — Günlük satışlar*",
            `Tarih: ${new Date().toLocaleDateString("tr-TR")}`,
            "",
            ...sales.slice(0, 30).map((s) => {
              const paid = roundMoney(s.paidAmount ?? 0);
              const rem = roundMoney(s.totalRevenue - paid);
              return `${formatDateTr(s.date)} · ${salePartyName(s)} · brüt ${formatEur(s.totalRevenue)} · kalan ${formatEur(rem)}`;
            }),
            sales.length > 30 ? "…" : "",
          ]
            .filter(Boolean)
            .join("\n"),
        }
      : null
  );

  function priceForProduct(productId: string): string {
    if (partyPrices[productId] != null) {
      return String(partyPrices[productId]);
    }
    const p = products.find((x) => x._id === productId);
    return p?.defaultSalePrice != null ? String(p.defaultSalePrice) : "";
  }

  function updateLine(idx: number, patch: Partial<DraftLine>) {
    setLines((rows) =>
      rows.map((r, i) => (i === idx ? { ...r, ...patch } : r))
    );
  }

  function resetForm() {
    setEditingId(null);
    setEditingOpeningId(null);
    setOpeningAmount("");
    setOpeningNote("");
    setOpeningPaidAmount("");
    setOpeningPayMethod("cash");
    setOpeningPayDate(date);
    setLines([emptyLine()]);
    setPaidAmount("");
    setPaymentDate(date);
    setConsumeStock(false);
    setInvoiced(true);
  }

  function startEdit(s: Sale) {
    if (s.isOpening) {
      setEditingId(null);
      setEditingOpeningId(s._id);
      setPartyId(salePartyId(s));
      setDate(toDateInputValue(s.date));
      setOpeningAmount(String(s.totalRevenue ?? 0));
      setOpeningNote((s.note || "").trim());
      setOpeningPaidAmount(String(s.paidAmount ?? 0));
      setOpeningPayMethod(s.lastPayment?.method === "bank" ? "bank" : "cash");
      setOpeningPayDate(
        s.lastPayment?.date
          ? toDateInputValue(s.lastPayment.date)
          : toDateInputValue(s.date)
      );
      setLines([emptyLine()]);
      setMsg("");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setEditingOpeningId(null);
    setOpeningAmount("");
    setOpeningNote("");
    setEditingId(s._id);
    setPartyId(salePartyId(s));
    setDate(toDateInputValue(s.date));
    setPaymentDate(toDateInputValue(s.date));
    setPaidAmount("");
    setConsumeStock(false);
    setInvoiced(saleIsInvoiced(s));
    setPaymentMethod(s.lastPayment?.method === "bank" ? "bank" : "cash");
    setPaymentDate(
      s.lastPayment?.date
        ? toDateInputValue(s.lastPayment.date)
        : toDateInputValue(s.date)
    );
    setPaidAmount(
      (s.paidAmount ?? 0) > 0 ? String(s.paidAmount) : ""
    );
    setLines(
      s.lines?.length
        ? s.lines.map((l) => ({
            productId: lineProductId(l),
            qty: String(l.qty),
            unitPrice: String(l.unitPrice ?? ""),
          }))
        : [emptyLine()]
    );
    setMsg("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function removeSale(s: Sale) {
    if (
      !window.confirm(
        `${formatDateTr(s.date)} · ${salePartyName(s)} ${
          s.isOpening ? "açılış alacağı" : "satışı"
        } silinsin mi?${
          (s.paidAmount ?? 0) > 0 ? " Tahsilatlar da silinir." : ""
        }`
      )
    ) {
      return;
    }
    setBusyId(s._id);
    const res = s.isOpening
      ? await fetch(`/api/receivables/opening/${s._id}`, { method: "DELETE" })
      : await fetch(`/api/sales/${s._id}`, { method: "DELETE" });
    setBusyId(null);
    if (!res.ok) {
      const data = await readJsonBody(res);
      setMsgError(true);
      setMsg(jsonErrorMessage(data, "Silinemedi"));
      return;
    }
    if (editingId === s._id || editingOpeningId === s._id) resetForm();
    if (paySaleId === s._id) setPaySaleId("");
    setMsgError(false);
    setMsg(s.isOpening ? "Açılış alacağı silindi" : "Satış silindi");
    load();
  }

  async function submitOpeningEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingOpeningId) return;
    const amt = Number(openingAmount);
    if (!partyId || !(amt > 0)) {
      setMsgError(true);
      setMsg("Müşteri ve tutar zorunlu");
      return;
    }
    setBusy(true);
    const paid = Math.max(0, Number(openingPaidAmount) || 0);
    const res = await fetch(`/api/receivables/opening/${editingOpeningId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        partyId,
        date: dateInputToIso(date),
        amount: amt,
        note: openingNote.trim() || undefined,
        paidAmount: paid,
        paymentMethod: paid > 0 ? openingPayMethod : undefined,
        paymentDate: paid > 0 ? dateInputToIso(openingPayDate) : undefined,
      }),
    });
    const data = await readJsonBody(res);
    setBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(data, "Güncellenemedi"));
      return;
    }
    setMsgError(false);
    setMsg(`Açılış alacağı güncellendi — ${formatEur(amt)}`);
    resetForm();
    load();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const payloadLines = lines
      .filter((l) => l.productId && Number(l.qty) > 0)
      .map((l) => ({
        productId: l.productId,
        qty: Number(l.qty),
        unitPrice: l.unitPrice === "" ? undefined : Number(l.unitPrice),
      }));

    if (payloadLines.length === 0) {
      setMsgError(true);
      setMsg("En az bir ürün + miktar gir");
      return;
    }

    setBusy(true);

    if (editingId) {
      const res = await fetch(`/api/sales/${editingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          partyId,
          date: dateInputToIso(date),
          lines: payloadLines,
          invoiced,
          ...(Number(paidAmount) > 0
            ? {
                paymentMethod,
                paymentDate: dateInputToIso(paymentDate),
              }
            : {}),
        }),
      });
      const data = await readJsonBody<{ error?: string; totalRevenue?: number }>(
        res
      );
      setBusy(false);
      if (!res.ok) {
        setMsgError(true);
        setMsg(jsonErrorMessage(data, "Güncellenemedi"));
        return;
      }
      setMsgError(false);
      setMsg(
        `Güncellendi — ${invoiced ? "brüt" : "faturasız"} ${formatEur(data?.totalRevenue ?? 0)}`
      );
      setPartyPrices((prev) => {
        const next = { ...prev };
        for (const l of payloadLines) {
          if (l.unitPrice != null) next[l.productId] = l.unitPrice;
        }
        return next;
      });
      resetForm();
      load();
      return;
    }

    const paid = Math.max(0, Number(paidAmount) || 0);
    const res = await fetch("/api/sales", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        partyId,
        date: dateInputToIso(date),
        consumeStock,
        invoiced,
        paidAmount: paid,
        paymentDate: paid > 0 ? dateInputToIso(paymentDate) : undefined,
        paymentMethod: paid > 0 ? paymentMethod : undefined,
        lines: payloadLines,
      }),
    });
    const data = await readJsonBody<{
      error?: string;
      totalRevenue?: number;
      creditApplied?: number;
      appliedToOtherDebts?: number;
      creditAdded?: number;
    }>(res);
    setBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(data, "Kayıt başarısız"));
      return;
    }
    setMsgError(false);
    const extra: string[] = [];
    if ((data?.creditApplied ?? 0) > 0.0001) {
      extra.push(`avans düşüldü ${formatEur(data?.creditApplied ?? 0)}`);
    }
    if ((data?.appliedToOtherDebts ?? 0) > 0.0001) {
      extra.push(
        `${formatEur(data?.appliedToOtherDebts ?? 0)} diğer borca yazıldı`
      );
    }
    if ((data?.creditAdded ?? 0) > 0.0001) {
      extra.push(
        `${formatEur(data?.creditAdded ?? 0)} sonraki siparişe avans kaldı`
      );
    }
    setMsg(
      `Kaydedildi — ${payloadLines.length} ürün · ${invoiced ? "brüt" : "faturasız"} ${formatEur(data?.totalRevenue ?? 0)}${extra.length ? ` · ${extra.join(" · ")}` : ""}`
    );
    setPartyPrices((prev) => {
      const next = { ...prev };
      for (const l of payloadLines) {
        if (l.unitPrice != null) next[l.productId] = l.unitPrice;
      }
      return next;
    });
    resetForm();
    load();
  }

  async function submitPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!paySaleId || !selectedPay) {
      setMsgError(true);
      setMsg("Tahsilat için satış seç");
      return;
    }
    const amount = Number(payAmount);
    if (!(amount > 0)) {
      setMsgError(true);
      setMsg("Tahsilat tutarı zorunlu");
      return;
    }
    setPayBusy(true);
    const res = await fetch(`/api/sales/${paySaleId}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amount,
        date: dateInputToIso(payDate),
        method: payMethod,
      }),
    });
    const data = await readJsonBody<{
      error?: string;
      sale?: Sale;
      appliedToOtherDebts?: number;
      creditAdded?: number;
    }>(res);
    setPayBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(data, "Tahsilat kaydedilemedi"));
      return;
    }
    setMsgError(false);
    const payExtra: string[] = [];
    if ((data?.appliedToOtherDebts ?? 0) > 0.0001) {
      payExtra.push(
        `${formatEur(data?.appliedToOtherDebts ?? 0)} diğer borca yazıldı`
      );
    }
    if ((data?.creditAdded ?? 0) > 0.0001) {
      payExtra.push(
        `${formatEur(data?.creditAdded ?? 0)} sonraki siparişe avans kaldı`
      );
    }
    setMsg(
      payExtra.length
        ? `Tahsilat kaydedildi · ${payExtra.join(" · ")}`
        : "Tahsilat kaydedildi"
    );
    setPayAmount("");
    const updated = data?.sale;
    if (
      updated &&
      roundMoney(updated.totalRevenue - (updated.paidAmount ?? 0)) <= 0.0001
    ) {
      setPaySaleId("");
    }
    load();
  }

  return (
    <div>
      <PageHeader
        title="Günlük satışlar"
        description="Şube / toptan satış. Müşteriye özel son fiyat hatırlanır. Faturalıysa birim net + KDV (brüt); faturasızda KDV eklenmez."
        actions={
          <Link href="/tepsi/aylik" className={btnGhost}>
            Aylık ürün özeti →
          </Link>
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
            {editingOpeningId
              ? "Açılış alacağı düzenle"
              : editingId
                ? "Satış düzenle"
                : "Yeni sevkiyat"}
          </h3>
          {editingId || editingOpeningId ? (
            <button type="button" className={btnGhost} onClick={resetForm}>
              İptal
            </button>
          ) : null}
        </div>

        {editingOpeningId ? (
          <form onSubmit={submitOpeningEdit} className="space-y-3">
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Tarih">
                <input
                  className={inputClass}
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                />
              </Field>
              <Field label="Şube / toptan">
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
                    <optgroup label="Toptan müşteriler">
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
                </select>
              </Field>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Tutar (EUR)">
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
              <Field label="Not">
                <input
                  className={inputClass}
                  value={openingNote}
                  onChange={(e) => setOpeningNote(e.target.value)}
                  placeholder="Açılış alacağı"
                />
              </Field>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <Field label="Peşin tahsilat">
                <input
                  className={inputClass}
                  type="number"
                  step="any"
                  min="0"
                  value={openingPaidAmount}
                  onChange={(e) => setOpeningPaidAmount(e.target.value)}
                />
              </Field>
              <Field label="Tahsilat yöntemi">
                <select
                  className={inputClass}
                  value={openingPayMethod}
                  onChange={(e) => setOpeningPayMethod(e.target.value)}
                  disabled={!(Number(openingPaidAmount) > 0)}
                >
                  <option value="cash">Nakit</option>
                  <option value="bank">Banka</option>
                </select>
              </Field>
              <Field label="Tahsilat tarihi">
                <input
                  className={inputClass}
                  type="date"
                  value={openingPayDate}
                  onChange={(e) => setOpeningPayDate(e.target.value)}
                  disabled={!(Number(openingPaidAmount) > 0)}
                />
              </Field>
            </div>
            <p className="text-sm text-(--muted)">
              Açılış alacağı ciroya yazılmaz. Nakit/banka burada düzeltilebilir.
            </p>
            <button className={btnPrimary} type="submit" disabled={busy}>
              {busy ? "Kaydediliyor…" : "Açılış alacağını güncelle"}
            </button>
          </form>
        ) : (
        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Tarih">
              <input
                className={inputClass}
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  setPaymentDate(e.target.value);
                }}
                required
              />
            </Field>
            <Field label="Şube / toptan">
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
                  <optgroup label="Toptan müşteriler">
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
              </select>
              {(parties.find((p) => p._id === partyId)?.saleCredit ?? 0) >
              0.0001 ? (
                <p className="mt-1 text-xs text-(--muted)">
                  Avans{" "}
                  {formatEur(
                    parties.find((p) => p._id === partyId)?.saleCredit ?? 0
                  )}{" "}
                  bu sevkiyata düşer.
                </p>
              ) : null}
            </Field>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">Ürünler</span>
              <button
                type="button"
                className={btnGhost}
                onClick={() => setLines((rows) => [...rows, emptyLine()])}
              >
                + Ürün ekle
              </button>
            </div>

            {lines.map((line, idx) => (
              <div
                key={idx}
                className="grid gap-2 md:grid-cols-[1fr_6rem_8rem_auto] md:items-end"
              >
                <Field label={idx === 0 ? "Ürün" : " "}>
                  <SearchableSelect
                    required={idx === 0}
                    placeholder="Harf yaz, ürün süzülür"
                    value={line.productId}
                    onChange={(id) => {
                      updateLine(idx, {
                        productId: id,
                        unitPrice: id ? priceForProduct(id) : "",
                      });
                    }}
                    options={products.map((p) => ({
                      value: p._id,
                      label: `${p.name} (${p.unit})`,
                      keywords: `${p.name} ${p.unit}`,
                    }))}
                  />
                </Field>
                <Field label={idx === 0 ? "Miktar" : " "}>
                  <input
                    className={inputClass}
                    type="number"
                    step="any"
                    min="0"
                    value={line.qty}
                    onChange={(e) => updateLine(idx, { qty: e.target.value })}
                    required={Boolean(line.productId)}
                  />
                </Field>
                <Field
                  label={
                    idx === 0
                      ? partyId && Object.keys(partyPrices).length
                        ? "Net birim (müşteri fiyatı)"
                        : "Net birim (EUR)"
                      : " "
                  }
                >
                  <input
                    className={inputClass}
                    type="number"
                    step="any"
                    min="0"
                    value={line.unitPrice}
                    onChange={(e) =>
                      updateLine(idx, { unitPrice: e.target.value })
                    }
                    placeholder="opsiyonel"
                  />
                </Field>
                <button
                  type="button"
                  className={`${btnGhost} mb-0.5`}
                  disabled={lines.length <= 1}
                  onClick={() =>
                    setLines((rows) =>
                      rows.length <= 1
                        ? rows
                        : rows.filter((_, i) => i !== idx)
                    )
                  }
                >
                  Sil
                </button>
              </div>
            ))}

            {draftTotal.gross > 0 ? (
              <p className="text-sm text-(--muted)">
                {invoiced ? (
                  <>
                    Tahmini net:{" "}
                    <span className="font-medium text-(--ink)">
                      {formatEur(draftTotal.net)}
                    </span>
                    <span className="mx-2">·</span>
                    Brüt (KDV dahil):{" "}
                    <span className="font-medium text-(--ink)">
                      {formatEur(draftTotal.gross)}
                    </span>
                  </>
                ) : (
                  <>
                    Faturasız tutar:{" "}
                    <span className="font-medium text-(--ink)">
                      {formatEur(draftTotal.gross)}
                    </span>
                    <span className="ml-2 text-xs">(KDV yok)</span>
                  </>
                )}
              </p>
            ) : null}
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!invoiced}
              onChange={(e) => setInvoiced(!e.target.checked)}
            />
            Faturasız — KDV ekleme
          </label>

          {!editingId ? (
            <>
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                <Field label="Tahsilat (şimdi)">
                  <input
                    className={inputClass}
                    type="number"
                    step="any"
                    min="0"
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    placeholder="0 = borç"
                  />
                </Field>
                <Field label="Tahsilat tarihi">
                  <input
                    className={inputClass}
                    type="date"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    disabled={!paidAmount || Number(paidAmount) <= 0}
                  />
                </Field>
                <Field label="Tahsilat yöntemi">
                  <select
                    className={inputClass}
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    disabled={!paidAmount || Number(paidAmount) <= 0}
                  >
                    <option value="cash">Nakit</option>
                    <option value="bank">Banka</option>
                  </select>
                </Field>
              </div>

              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={consumeStock}
                  onChange={(e) => setConsumeStock(e.target.checked)}
                />
                Reçeteden stok düş
              </label>
            </>
          ) : (
            <>
              {Number(paidAmount) > 0 ? (
                <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                  <Field label="Kayıtlı tahsilat">
                    <input
                      className={inputClass}
                      value={formatEur(Number(paidAmount) || 0)}
                      disabled
                    />
                  </Field>
                  <Field label="Tahsilat yöntemi">
                    <select
                      className={inputClass}
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                    >
                      <option value="cash">Nakit</option>
                      <option value="bank">Banka</option>
                    </select>
                  </Field>
                  <Field label="Tahsilat tarihi">
                    <input
                      className={inputClass}
                      type="date"
                      value={paymentDate}
                      onChange={(e) => setPaymentDate(e.target.value)}
                    />
                  </Field>
                </div>
              ) : (
                <p className="text-sm text-(--muted)">
                  Bu satışta peşin tahsilat yok. Yeni tahsilat için alttaki paneli
                  kullan.
                </p>
              )}
              <p className="text-sm text-(--muted)">
                Stok düşümü düzenlemede yeniden uygulanmaz.
              </p>
            </>
          )}

          <button className={btnPrimary} type="submit" disabled={busy}>
            {busy
              ? "Kaydediliyor…"
              : editingId
                ? "Satışı güncelle"
                : "Sevkiyatı kaydet"}
          </button>
        </form>
        )}
      </Panel>

      <Panel className="mb-4">
        <h3 className="mb-3 font-medium">Tahsilat</h3>
        <form
          onSubmit={submitPayment}
          className="grid gap-3 md:grid-cols-2 lg:grid-cols-5"
        >
          <Field label="Satış (açık alacak)">
            <select
              className={inputClass}
              value={paySaleId}
              onChange={(e) => {
                setPaySaleId(e.target.value);
                const s = openSales.find((x) => x._id === e.target.value);
                if (s) setPayAmount(String(s.remaining));
              }}
            >
              <option value="">Seç</option>
              {openSales.map((s) => (
                <option key={s._id} value={s._id}>
                  {formatDateTr(s.date)} · {salePartyName(s)} · kalan{" "}
                  {formatEur(s.remaining)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tahsilat tarihi">
            <input
              className={inputClass}
              type="date"
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
              required
            />
          </Field>
          <Field label="AFM">
            <input className={inputClass} value={selectedPayAfm} readOnly />
          </Field>
          <Field
            label={
              selectedPay
                ? `Tutar (kalan ${formatEur(selectedPay.remaining)}, fazlası borca / sonraki siparişe)`
                : "Tutar"
            }
          >
            <input
              className={inputClass}
              type="number"
              step="any"
              min="0"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              required
            />
          </Field>
          <Field label="Yöntem">
            <select
              className={inputClass}
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value)}
            >
              <option value="cash">Nakit</option>
              <option value="bank">Banka</option>
            </select>
          </Field>
          <div className="lg:col-span-5">
            <button className={btnPrimary} type="submit" disabled={payBusy}>
              {payBusy ? "Kaydediliyor…" : "Tahsilatı kaydet"}
            </button>
          </div>
        </form>
      </Panel>

      <Panel className="overflow-x-auto">
        <table className="w-full min-w-160 text-left text-sm">
          <thead className="text-(--muted)">
            <tr>
              <th className="pb-2">Tarih</th>
              <th className="pb-2">Müşteri</th>
              <th className="pb-2">Ürünler</th>
              <th className="pb-2">Ciro</th>
              <th className="pb-2">Fatura</th>
              <th className="pb-2">Tahsilat</th>
              <th className="pb-2">Kalan</th>
              <th className="pb-2">Tahsilat tarihi</th>
              <th className="pb-2">Yöntem</th>
              <th className="pb-2 w-28" />
            </tr>
          </thead>
          <tbody>
            {sales.map((s) => {
              const t = salePartyType(s);
              const tag = t ? TYPE_LABEL[t] : null;
              const paid = roundMoney(s.paidAmount ?? 0);
              const remaining = roundMoney(s.totalRevenue - paid);
              const method = s.lastPayment?.method;
              const lineLabel = s.isOpening
                ? "Açılış alacağı"
                : s.lines?.length
                  ? s.lines
                      .map((l) => `${lineProductName(l)} × ${l.qty}`)
                      .join(" · ")
                  : "—";
              return (
                <tr key={s._id} className="border-t border-(--line)">
                  <td className="py-2">{formatDateTr(s.date)}</td>
                  <td className="py-2">
                    {salePartyName(s)}
                    {tag ? (
                      <span className="ml-1.5 text-xs text-(--muted)">
                        ({tag})
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 text-(--muted)">{lineLabel}</td>
                  <td className="py-2">{formatEur(s.totalRevenue)}</td>
                  <td className="py-2 text-(--muted)">
                    {s.isOpening
                      ? "Açılış"
                      : saleIsInvoiced(s)
                        ? "Faturalı"
                        : "Faturasız"}
                  </td>
                  <td className="py-2">{formatEur(paid)}</td>
                  <td className="py-2">{formatEur(remaining)}</td>
                  <td className="py-2">
                    {s.lastPayment?.date
                      ? formatDateTr(s.lastPayment.date)
                      : "—"}
                  </td>
                  <td className="py-2">
                    {method ? (METHOD_LABEL[method] ?? method) : "—"}
                  </td>
                  <td className="py-2">
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        className={`${btnGhost} px-2 py-1 text-xs`}
                        disabled={busyId === s._id}
                        onClick={() => startEdit(s)}
                      >
                        Düzenle
                      </button>
                      <button
                        type="button"
                        className={`${btnGhost} px-2 py-1 text-xs text-red-700`}
                        disabled={busyId === s._id}
                        onClick={() => removeSale(s)}
                      >
                        Sil
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
