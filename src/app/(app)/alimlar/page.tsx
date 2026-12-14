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
  upperTr,
  todayInputValue,
  dateInputToIso,
  formatDateTr,
  toDateInputValue,
} from "@/lib/utils";
import { roundMoney, vatAmount } from "@/lib/vat";
import { readJsonBody, jsonErrorMessage } from "@/lib/http";
import { SearchableSelect } from "@/components/ui/SearchableSelect";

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

type DraftLine = {
  materialId: string;
  qty: string;
  unitPriceNet: string;
  vatRate: number;
  expiryDate: string;
};

function emptyLine(): DraftLine {
  return {
    materialId: "",
    qty: "",
    unitPriceNet: "",
    vatRate: 0.13,
    expiryDate: "",
  };
}

type MydataRecvLine = {
  lineNumber: number;
  itemCode: string;
  description: string;
  qty: number;
  unitPrice: number;
  netValue: number;
  vatRate: number;
  materialId: string | null;
  materialName: string | null;
  suggestedMaterialId: string | null;
  suggestedMaterialName: string | null;
};

type MydataRecvPreview = {
  invoice: {
    mark: string;
    issueDate: string;
    series: string;
    aa: string;
    issuerVat: string;
    issuerName: string;
    totalNet: number;
    totalVat: number;
    totalGross: number;
  };
  alreadyImported: boolean;
  party: { _id: string; name: string; code?: string } | null;
  lines: MydataRecvLine[];
};

type MydataRecvListItem = {
  mark: string;
  issueDate: string;
  series: string;
  aa: string;
  issuerName: string;
  issuerVat: string;
  totalGross: number;
  alreadyImported: boolean;
};

function draftFromPurchaseLine(line?: PurchaseLine): DraftLine {
  const vat =
    line?.vatRate === 0 || line?.vatRate === 0.13 || line?.vatRate === 0.24
      ? line.vatRate
      : 0.13;
  return {
    materialId: lineMaterialId(line),
    qty: line?.qty != null ? String(line.qty) : "",
    unitPriceNet:
      line?.unitPriceNet != null ? String(line.unitPriceNet) : "",
    vatRate: vat,
    expiryDate: line?.expiryDate ? toDateInputValue(line.expiryDate) : "",
  };
}

export default function AlimlarPage() {
  const [suppliers, setSuppliers] = useState<Party[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingOpening, setEditingOpening] = useState(false);
  const [partyId, setPartyId] = useState("");
  const [supplierPrices, setSupplierPrices] = useState<Record<string, number>>(
    {}
  );
  const [lines, setLines] = useState<DraftLine[]>([emptyLine()]);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [paidAmount, setPaidAmount] = useState("0");
  const [openingAmount, setOpeningAmount] = useState("");
  const [openingNote, setOpeningNote] = useState("");
  const [paidCash, setPaidCash] = useState("");
  const [paidBank, setPaidBank] = useState("");
  const [createPayMethod, setCreatePayMethod] = useState("bank");
  const [date, setDate] = useState(todayInputValue());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [msgError, setMsgError] = useState(false);

  const [payPurchaseId, setPayPurchaseId] = useState("");
  const [payDate, setPayDate] = useState(todayInputValue());
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("bank");
  const [payBusy, setPayBusy] = useState(false);

  const [mydataDate, setMydataDate] = useState(todayInputValue());
  const [mydataList, setMydataList] = useState<MydataRecvListItem[]>([]);
  const [mydataPreview, setMydataPreview] = useState<MydataRecvPreview | null>(
    null
  );
  const [mydataPartyId, setMydataPartyId] = useState("");
  const [mydataMaterialMap, setMydataMaterialMap] = useState<
    Record<string, string>
  >({});
  const [mydataBusy, setMydataBusy] = useState(false);

  async function load() {
    const [p, m, pu] = await Promise.all([
      fetch("/api/parties?type=supplier").then((r) => readJsonBody(r)),
      fetch("/api/materials").then((r) => readJsonBody(r)),
      fetch("/api/purchases").then((r) => readJsonBody(r)),
    ]);
    setSuppliers(Array.isArray(p) ? p : []);
    setMaterials(Array.isArray(m) ? m : []);
    setPurchases(Array.isArray(pu) ? pu : []);
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!partyId || editingId) {
      if (!partyId) setSupplierPrices({});
      return;
    }
    let cancelled = false;
    fetch(`/api/purchases/last-prices?partyId=${encodeURIComponent(partyId)}`)
      .then((r) => readJsonBody(r))
      .then((json) => {
        if (cancelled) return;
        const map =
          json &&
          typeof json === "object" &&
          "prices" in json &&
          json.prices &&
          typeof json.prices === "object"
            ? (json.prices as Record<string, number>)
            : {};
        setSupplierPrices(map);
        setLines((rows) =>
          rows.map((row) => {
            if (!row.materialId || map[row.materialId] == null) return row;
            return { ...row, unitPriceNet: String(map[row.materialId]) };
          })
        );
      })
      .catch(() => {
        if (!cancelled) setSupplierPrices({});
      });
    return () => {
      cancelled = true;
    };
  }, [partyId, editingId]);

  const preview = useMemo(() => {
    let lineNet = 0;
    let lineVat = 0;
    let any = false;
    for (const line of lines) {
      const q = Number(line.qty);
      const net = Number(line.unitPriceNet);
      if (!(q > 0) || !(net >= 0) || Number.isNaN(q) || Number.isNaN(net)) {
        continue;
      }
      any = true;
      const n = roundMoney(q * net);
      lineNet += n;
      lineVat += roundMoney(vatAmount(n, line.vatRate));
    }
    if (!any) return null;
    const totalGross = roundMoney(lineNet + lineVat);
    const paid = Math.max(0, Number(paidAmount) || 0);
    return {
      lineNet: roundMoney(lineNet),
      lineVat: roundMoney(lineVat),
      totalGross,
      paid,
      remaining: roundMoney(totalGross - paid),
    };
  }, [lines, paidAmount]);

  const openPurchases = useMemo(
    () =>
      purchases.filter(
        (p) => roundMoney((p.totalGross ?? 0) - (p.paidAmount ?? 0)) > 0.0001
      ),
    [purchases]
  );

  const payOptions = useMemo(
    () =>
      openPurchases.map((p) => {
        const rem = roundMoney(p.totalGross - p.paidAmount);
        const label = p.isOpening ? "açılış borcu" : p.invoiceNo || "faturasız";
        const name = p.partyId?.name ?? "";
        return {
          value: p._id,
          label: `${formatDateTr(p.date)} · ${name || "—"} · ${label} · kalan ${formatEur(rem)}`,
          keywords: `${name} ${label} ${p.invoiceNo ?? ""}`,
        };
      }),
    [openPurchases]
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

  const supplierOptions = useMemo(
    () =>
      suppliers.map((s) => ({
        value: s._id,
        label: s.name,
        keywords: s.code ?? "",
      })),
    [suppliers]
  );

  const materialOptions = useMemo(
    () =>
      materials.map((m) => ({
        value: m._id,
        label: m.code?.trim()
          ? `${m.name} — ${m.code.trim()} (${upperTr(m.unit)})`
          : `${m.name} (${upperTr(m.unit)})`,
        keywords: `${m.name} ${m.code ?? ""} ${m.unit}`,
      })),
    [materials]
  );

  function resetForm() {
    setEditingId(null);
    setEditingOpening(false);
    setPartyId("");
    setLines([emptyLine()]);
    setInvoiceNo("");
    setPaidAmount("0");
    setOpeningAmount("");
    setOpeningNote("");
    setPaidCash("");
    setPaidBank("");
    setCreatePayMethod("bank");
    setDate(todayInputValue());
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
      setLines([emptyLine()]);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    setEditingOpening(false);
    setInvoiceNo(p.invoiceNo || "");
    setLines(
      p.lines?.length ? p.lines.map((line) => draftFromPurchaseLine(line)) : [emptyLine()]
    );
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
      const data = await readJsonBody(res);
      setBusy(false);
      if (!res.ok) {
        setMsgError(true);
        setMsg(jsonErrorMessage(data, "Silinemedi"));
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
    const data = await readJsonBody(res);
    setBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(data, "Silinemedi"));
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
      const data = await readJsonBody(res);
      setBusy(false);
      if (!res.ok) {
        setMsgError(true);
        setMsg(jsonErrorMessage(data, "Güncellenemedi"));
        return;
      }
      setMsgError(false);
      setMsg("Açılış borcu güncellendi");
      resetForm();
      load();
      return;
    }

    const filled = lines.filter(
      (line) =>
        line.materialId ||
        line.qty.trim() ||
        line.unitPriceNet.trim() ||
        line.expiryDate.trim()
    );
    if (!filled.length) {
      setMsgError(true);
      setMsg("Hammadde seç");
      return;
    }
    const payloadLines = [];
    for (const line of filled) {
      if (!line.materialId) {
        setMsgError(true);
        setMsg("Hammadde seç");
        return;
      }
      const q = Number(line.qty);
      const net = Number(line.unitPriceNet);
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
      const vat =
        line.vatRate === 0 || line.vatRate === 0.13 || line.vatRate === 0.24
          ? line.vatRate
          : 0.13;
      payloadLines.push({
        materialId: line.materialId,
        qty: q,
        unitPriceNet: net,
        vatRate: vat,
        expiryDate: line.expiryDate.trim()
          ? dateInputToIso(line.expiryDate)
          : undefined,
      });
    }
    const previewGross = roundMoney(
      payloadLines.reduce((sum, line) => {
        const n = roundMoney(line.qty * line.unitPriceNet);
        return sum + n + roundMoney(vatAmount(n, line.vatRate));
      }, 0)
    );

    setBusy(true);
    if (editingId) {
      const cash = Math.max(0, Number(paidCash) || 0);
      const bank = Math.max(0, Number(paidBank) || 0);
      const paid = roundMoney(cash + bank);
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
          lines: payloadLines,
          paidCash: cash,
          paidBank: bank,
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
        lines: payloadLines,
      }),
    });
    const data = await readJsonBody(res);
    setBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(data, "Alım kaydedilemedi"));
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
    const data = await readJsonBody<{
      purchase?: PurchaseRow;
      appliedToOtherDebts?: number;
      creditAdded?: number;
    }>(res);
    setPayBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(data, "Ödeme kaydedilemedi"));
      return;
    }
    const bits = ["Ödeme kaydedildi"];
    if ((data?.appliedToOtherDebts ?? 0) > 0.0001) {
      bits.push(
        `${formatEur(data?.appliedToOtherDebts ?? 0)} diğer borca yazıldı`
      );
    }
    if ((data?.creditAdded ?? 0) > 0.0001) {
      bits.push(
        `${formatEur(data?.creditAdded ?? 0)} sonraki alıma avans kaldı`
      );
    }
    setMsgError(false);
    setMsg(bits.join(" · "));
    setPayAmount("");
    setPayDate(todayInputValue());
    setPayMethod("bank");
    const updated = data?.purchase;
    if (updated && roundMoney(updated.totalGross - updated.paidAmount) <= 0.0001) {
      setPayPurchaseId("");
    }
    load();
  }

  function applyMydataPreview(preview: MydataRecvPreview) {
    setMydataPreview(preview);
    setMydataPartyId(preview.party?._id ?? "");
    const init: Record<string, string> = {};
    for (const line of preview.lines) {
      const code = line.itemCode || `line-${line.lineNumber}`;
      init[code] =
        line.materialId ||
        line.suggestedMaterialId ||
        init[code] ||
        "";
    }
    setMydataMaterialMap(init);
    if (preview.alreadyImported) {
      setMsgError(true);
      setMsg(
        `Bu fatura zaten aktarılmış (${preview.invoice.series} ${preview.invoice.aa})`
      );
    }
  }

  async function listMydataReceived() {
    setMydataBusy(true);
    setMsg("");
    setMsgError(false);
    setMydataPreview(null);
    try {
      const res = await fetch(
        `/api/mydata/received/invoices?date=${encodeURIComponent(mydataDate)}`
      );
      const data = await readJsonBody<{ items?: MydataRecvListItem[] }>(res);
      if (!res.ok) {
        setMsgError(true);
        setMsg(jsonErrorMessage(data, "Liste alınamadı"));
        setMydataList([]);
        return;
      }
      const items = Array.isArray(data?.items) ? data.items : [];
      setMydataList(items);
      if (!items.length) {
        setMsgError(true);
        setMsg("Bu tarihte size kesilmiş fatura yok");
      }
    } catch (e) {
      setMsgError(true);
      setMsg(e instanceof Error ? e.message : "Liste alınamadı");
    } finally {
      setMydataBusy(false);
    }
  }

  async function openMydataReceived(item: MydataRecvListItem) {
    setMydataBusy(true);
    setMsg("");
    setMsgError(false);
    try {
      const qs = new URLSearchParams({
        mark: item.mark,
        date: item.issueDate || mydataDate,
      });
      const res = await fetch(`/api/mydata/received/invoice?${qs}`);
      const data = await readJsonBody(res);
      if (!res.ok) {
        setMsgError(true);
        setMsg(jsonErrorMessage(data, "Fatura açılamadı"));
        return;
      }
      applyMydataPreview(data as MydataRecvPreview);
    } catch (e) {
      setMsgError(true);
      setMsg(e instanceof Error ? e.message : "Fatura açılamadı");
    } finally {
      setMydataBusy(false);
    }
  }

  async function fetchLastMydataReceived() {
    setMydataBusy(true);
    setMsg("");
    setMsgError(false);
    try {
      const res = await fetch("/api/mydata/received/invoice");
      const data = await readJsonBody(res);
      if (!res.ok) {
        setMsgError(true);
        setMsg(jsonErrorMessage(data, "Fatura çekilemedi"));
        return;
      }
      applyMydataPreview(data as MydataRecvPreview);
    } catch (e) {
      setMsgError(true);
      setMsg(e instanceof Error ? e.message : "Fatura çekilemedi");
    } finally {
      setMydataBusy(false);
    }
  }

  async function importMydataReceived() {
    if (!mydataPreview) return;
    if (mydataPreview.alreadyImported) {
      setMsgError(true);
      setMsg("Bu fatura zaten aktarılmış");
      return;
    }
    if (!mydataPartyId) {
      setMsgError(true);
      setMsg("Tedarikçi seçin");
      return;
    }
    const materialMaps: {
      itemCode: string;
      materialId: string;
      description?: string;
    }[] = [];
    for (const line of mydataPreview.lines) {
      const code = line.itemCode || `line-${line.lineNumber}`;
      const materialId = mydataMaterialMap[code] || line.materialId || "";
      if (!materialId) {
        setMsgError(true);
        setMsg(`Malzeme eşle: ${line.description || code}`);
        return;
      }
      if (line.itemCode) {
        materialMaps.push({
          itemCode: line.itemCode,
          materialId,
          description: line.description,
        });
      }
    }

    setMydataBusy(true);
    setMsg("");
    setMsgError(false);
    try {
      const res = await fetch("/api/mydata/received/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mark: mydataPreview.invoice.mark,
          issueDate: mydataPreview.invoice.issueDate,
          partyId: mydataPartyId,
          materialMaps,
          savePartyAfm: true,
        }),
      });
      const data = await readJsonBody(res);
      if (!res.ok) {
        setMsgError(true);
        setMsg(jsonErrorMessage(data, "Aktarım başarısız"));
        return;
      }
      setMsg(
        `Alım aktarıldı · ${mydataPreview.invoice.series} ${mydataPreview.invoice.aa} · ${formatEur(mydataPreview.invoice.totalGross)}`
      );
      setMydataPreview(null);
      setMydataMaterialMap({});
      setMydataPartyId("");
      setMydataList((prev) =>
        prev.map((x) =>
          x.mark === mydataPreview.invoice.mark
            ? { ...x, alreadyImported: true }
            : x
        )
      );
      load();
    } catch (e) {
      setMsgError(true);
      setMsg(e instanceof Error ? e.message : "Aktarım başarısız");
    } finally {
      setMydataBusy(false);
    }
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
            <h3 className="rounded-md bg-[#1a4f7a] px-3 py-1.5 text-sm font-semibold text-white">
              myDATA gelen fatura
            </h3>
            <div className="flex flex-wrap gap-2">
              {mydataPreview ? (
                <button
                  type="button"
                  className={btnGhost}
                  disabled={mydataBusy}
                  onClick={() => {
                    setMydataPreview(null);
                    setMydataMaterialMap({});
                    setMydataPartyId("");
                  }}
                >
                  Listeye dön
                </button>
              ) : null}
              <button
                type="button"
                className={btnGhost}
                disabled={mydataBusy}
                onClick={fetchLastMydataReceived}
              >
                Son fatura
              </button>
              <button
                type="button"
                className={btnPrimary}
                disabled={mydataBusy}
                onClick={listMydataReceived}
              >
                {mydataBusy ? "Çekiliyor…" : "Günü listele"}
              </button>
            </div>
          </div>

          <div className="mb-3 grid max-w-xs gap-2">
            <Field label="Fatura tarihi">
              <input
                className={inputClass}
                type="date"
                value={mydataDate}
                onChange={(e) => setMydataDate(e.target.value)}
              />
            </Field>
          </div>

          {mydataPreview ? (
            <div className="space-y-3">
              <div className="grid gap-2 text-sm md:grid-cols-2">
                <p>
                  <span className="text-(--muted)">Fatura · </span>
                  {mydataPreview.invoice.series} {mydataPreview.invoice.aa}
                  <span className="text-(--muted)">
                    {" "}
                    · {mydataPreview.invoice.issueDate}
                  </span>
                </p>
                <p>
                  <span className="text-(--muted)">Tedarikçi · </span>
                  {mydataPreview.invoice.issuerName}
                  {mydataPreview.invoice.issuerVat
                    ? ` · AFM ${mydataPreview.invoice.issuerVat}`
                    : ""}
                </p>
                <p>
                  <span className="text-(--muted)">Toplam · </span>
                  {formatEur(mydataPreview.invoice.totalGross)}
                </p>
                <p className="truncate text-(--muted)">
                  MARK {mydataPreview.invoice.mark}
                </p>
              </div>

              <Field label="Tedarikçi">
                <SearchableSelect
                  required
                  placeholder={
                    mydataPreview.party
                      ? "AFM eşleşti — değiştirilebilir"
                      : "AFM yok — tedarikçi seç"
                  }
                  value={mydataPartyId}
                  onChange={setMydataPartyId}
                  options={supplierOptions}
                />
              </Field>

              <div className="overflow-x-auto">
                <table className="w-full min-w-160 text-left text-sm">
                  <thead>
                    <tr className="border-b border-(--line) text-(--muted)">
                      <th className="py-1 pr-2 font-medium">Kalem</th>
                      <th className="py-1 pr-2 font-medium">Miktar</th>
                      <th className="py-1 pr-2 font-medium">Net</th>
                      <th className="py-1 font-medium">Malzeme eşlemesi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mydataPreview.lines.map((line) => {
                      const code =
                        line.itemCode || `line-${line.lineNumber}`;
                      return (
                        <tr
                          key={`${code}-${line.lineNumber}`}
                          className="border-b border-(--line)/60 align-top"
                        >
                          <td className="py-2 pr-2">
                            <div className="font-medium">
                              {line.description}
                            </div>
                            <div className="text-xs text-(--muted)">
                              {line.itemCode || "—"} ·{" "}
                              {formatEur(line.unitPrice)}/birim · KDV %
                              {Math.round(line.vatRate * 100)}
                            </div>
                          </td>
                          <td className="py-2 pr-2 whitespace-nowrap">
                            {line.qty}
                          </td>
                          <td className="py-2 pr-2 whitespace-nowrap">
                            {formatEur(line.netValue)}
                          </td>
                          <td className="py-2">
                            <SearchableSelect
                              placeholder="Malzeme seç"
                              value={mydataMaterialMap[code] || ""}
                              onChange={(id) =>
                                setMydataMaterialMap((prev) => ({
                                  ...prev,
                                  [code]: id,
                                }))
                              }
                              options={materialOptions}
                            />
                            {!line.materialId &&
                            line.suggestedMaterialName ? (
                              <p className="mt-1 text-xs text-(--muted)">
                                öneri: {line.suggestedMaterialName}
                              </p>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={
                    mydataBusy ||
                    mydataPreview.alreadyImported ||
                    !mydataPartyId
                  }
                  onClick={importMydataReceived}
                >
                  {mydataBusy ? "Aktarılıyor…" : "Alıma aktar"}
                </button>
                {mydataPreview.alreadyImported ? (
                  <span className="text-sm text-red-700">
                    Bu MARK daha önce aktarılmış
                  </span>
                ) : null}
              </div>
            </div>
          ) : mydataList.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-140 text-left text-sm">
                <thead>
                  <tr className="border-b border-(--line) text-(--muted)">
                    <th className="py-1 pr-2 font-medium">No</th>
                    <th className="py-1 pr-2 font-medium">Tedarikçi</th>
                    <th className="py-1 pr-2 font-medium">Tutar</th>
                    <th className="py-1 font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {mydataList.map((item) => (
                    <tr
                      key={item.mark}
                      className="border-b border-(--line)/60"
                    >
                      <td className="py-2 pr-2 whitespace-nowrap">
                        {item.series} {item.aa}
                        <div className="text-xs text-(--muted)">
                          {item.issueDate}
                          {item.alreadyImported ? " · aktarıldı" : ""}
                        </div>
                      </td>
                      <td className="py-2 pr-2">
                        {item.issuerName || "—"}
                      </td>
                      <td className="py-2 pr-2 whitespace-nowrap">
                        {formatEur(item.totalGross)}
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          className={btnGhost}
                          disabled={mydataBusy}
                          onClick={() => openMydataReceived(item)}
                        >
                          Aç
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-(--muted)">
              Size kesilen faturalar (RequestDocs). Tarih →{" "}
              <strong>Günü listele</strong> veya <strong>Son fatura</strong>.
              Aktarım stoka girer + tedarikçi borcu açar.
            </p>
          )}
        </Panel>

        <Panel className="mb-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="rounded-md bg-[#9a6412] px-3 py-1.5 text-sm font-semibold text-white">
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
              <SearchableSelect
                value={partyId}
                onChange={setPartyId}
                options={supplierOptions}
                placeholder="Harf yaz, tedarikçi süzülür"
                emptyText="Eşleşen tedarikçi yok"
                required
              />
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
                <div className="md:col-span-2 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">Hammaddeler</span>
                    <button
                      type="button"
                      className={btnGhost}
                      onClick={() => setLines((rows) => [...rows, emptyLine()])}
                    >
                      + Hammadde ekle
                    </button>
                  </div>
                  {lines.map((line, idx) => (
                    <div
                      key={idx}
                      className="grid gap-2 md:grid-cols-[minmax(0,1.4fr)_5.5rem_6.5rem_8rem_9rem_auto] md:items-end"
                    >
                      <Field label={idx === 0 ? "Hammadde" : " "}>
                        <SearchableSelect
                          value={line.materialId}
                          required={idx === 0}
                          options={materialOptions}
                          placeholder="Harf yaz, hammadde süzülür"
                          emptyText="Eşleşen hammadde yok"
                          onChange={(id) => {
                            const m = materials.find((x) => x._id === id);
                            const last =
                              !editingId && id ? supplierPrices[id] : undefined;
                            setLines((rows) =>
                              rows.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      materialId: id,
                                      vatRate: m ? m.vatRate : row.vatRate,
                                      unitPriceNet: editingId
                                        ? row.unitPriceNet
                                        : last != null
                                          ? String(last)
                                          : "",
                                    }
                                  : row
                              )
                            );
                          }}
                        />
                      </Field>
                      <Field label={idx === 0 ? "KDV" : " "}>
                        <select
                          className={inputClass}
                          value={line.vatRate}
                          onChange={(e) => {
                            const vat = Number(e.target.value);
                            setLines((rows) =>
                              rows.map((row, i) =>
                                i === idx ? { ...row, vatRate: vat } : row
                              )
                            );
                          }}
                        >
                          <option value={0.13}>%13</option>
                          <option value={0.24}>%24</option>
                          <option value={0}>%0</option>
                        </select>
                      </Field>
                      <Field label={idx === 0 ? "Miktar" : " "}>
                        <input
                          className={inputClass}
                          type="number"
                          step="any"
                          value={line.qty}
                          required={idx === 0}
                          onChange={(e) => {
                            const qty = e.target.value;
                            setLines((rows) =>
                              rows.map((row, i) =>
                                i === idx ? { ...row, qty } : row
                              )
                            );
                          }}
                        />
                      </Field>
                      <Field label={idx === 0 ? "Birim fiyat net" : " "}>
                        <input
                          className={inputClass}
                          type="number"
                          step="any"
                          value={line.unitPriceNet}
                          required={idx === 0}
                          onChange={(e) => {
                            const unitPriceNet = e.target.value;
                            setLines((rows) =>
                              rows.map((row, i) =>
                                i === idx ? { ...row, unitPriceNet } : row
                              )
                            );
                          }}
                        />
                      </Field>
                      <Field label={idx === 0 ? "SKT" : " "}>
                        <input
                          className={inputClass}
                          type="date"
                          value={line.expiryDate}
                          onChange={(e) => {
                            const expiryDate = e.target.value;
                            setLines((rows) =>
                              rows.map((row, i) =>
                                i === idx ? { ...row, expiryDate } : row
                              )
                            );
                          }}
                        />
                      </Field>
                      <div className="pb-0.5">
                        {lines.length > 1 ? (
                          <button
                            type="button"
                            className={`${btnGhost} px-2 py-2 text-xs`}
                            onClick={() =>
                              setLines((rows) =>
                                rows.filter((_, i) => i !== idx)
                              )
                            }
                          >
                            Sil
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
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
          <h3 className="mb-3 rounded-md bg-[#1d4e89] px-3 py-1.5 text-sm font-semibold text-white">
            Ödeme
          </h3>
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
                <SearchableSelect
                  value={payPurchaseId}
                  options={payOptions}
                  placeholder="Harf yaz, fatura süzülür"
                  emptyText="Eşleşen fatura yok"
                  required
                  onChange={(id) => {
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
                />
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
                    ? `Tutar (kalan ${formatEur(selectedRemaining)}, fazlası diğer borca / sonraki alıma)`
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
        <div className="border-b-2 border-[#9a6412] pb-2">
          <p className="text-[10px] font-medium tracking-[0.14em] text-[#9a6412]">
            SMYRNI
          </p>
          <h1 className="text-lg leading-tight font-semibold">
            Tedarikçi kalan bakiyeleri
          </h1>
          <p className="text-xs text-[#5a6a60]">
            {new Date().toLocaleDateString("tr-TR")}
          </p>
        </div>
      </div>

      {supplierBalances.length ? (
        <Panel className="mb-4 overflow-x-auto print:border print:p-2">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 print:hidden">
            <h3 className="rounded-md bg-[#9a6412] px-3 py-1.5 text-sm font-semibold text-white">
              Tedarikçi bakiyeleri
            </h3>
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
          <h3 className="mb-2 hidden rounded-md bg-[#9a6412] px-3 py-1.5 text-sm font-semibold text-white print:block">
            Kalan bakiyesi olan tedarikçiler
          </h3>
          <table className="w-full text-left text-sm">
            <thead className="tone-gold">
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
          <h3 className="mb-2 rounded-md bg-[#9a6412] px-3 py-1.5 text-sm font-semibold text-white">
            Alım faturaları
          </h3>
          <table className="w-full min-w-140 text-left text-sm">
            <thead className="tone-gold">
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
                const sktDates = [
                  ...new Set(
                    (p.lines ?? [])
                      .map((l) => l.expiryDate)
                      .filter((d): d is string => Boolean(d))
                      .map((d) => formatDateTr(d))
                  ),
                ];
                const skt =
                  sktDates.length === 0
                    ? ""
                    : sktDates.length === 1
                      ? sktDates[0]
                      : `${sktDates[0]} +${sktDates.length - 1}`;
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
                    <td className="py-2">{skt || "—"}</td>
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
