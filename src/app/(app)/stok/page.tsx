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
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import {
  formatEur,
  formatQty,
  upperTr,
  formatDateTr,
  dateInputToIso,
  toDateInputValue,
  currentMonthInput,
  monthInputToIso,
} from "@/lib/utils";
import { grossFromNet, vatAmount } from "@/lib/vat";
import { readJsonBody, jsonErrorMessage } from "@/lib/http";

const MATERIAL_CATEGORY_OPTIONS = [
  "BAKLAVA",
  "LOKUM",
  "SÜTLÜ TATLILAR",
  "DONDURMA",
  "ÇIKOLATA",
  "TİCARİ MALLAR",
] as const;

type Material = {
  _id: string;
  name: string;
  code?: string;
  unit: string;
  category: string;
  vatRate: number;
  qtyOnHand: number;
  lastPurchasePrice: number;
};

type StockMovement = {
  _id: string;
  materialId: string | { _id: string; name?: string; code?: string };
  type: string;
  qty: number;
  unitPrice: number;
  vatRate?: number;
  date: string;
  note?: string;
  code?: string;
  expiryDate?: string;
  sourceMovementId?: string;
  partyId?: string | { _id: string; name?: string };
  purchaseId?:
    | string
    | {
        _id: string;
        invoiceNo?: string;
        totalGross?: number;
        paidAmount?: number;
      };
};

function materialIdOf(m: StockMovement): string {
  if (typeof m.materialId === "string") return m.materialId;
  return String(m.materialId._id);
}

function partyNameOf(m: StockMovement): string {
  if (!m.partyId) return "";
  if (typeof m.partyId === "string") return "";
  return m.partyId.name?.trim() || "";
}

function invoiceOf(m: StockMovement): string {
  if (!m.purchaseId || typeof m.purchaseId === "string") return "";
  return m.purchaseId.invoiceNo?.trim() || "";
}

function purchaseTotalsOf(m: StockMovement): {
  totalGross: number;
  paidAmount: number;
  remaining: number;
} | null {
  if (!m.purchaseId || typeof m.purchaseId === "string") return null;
  const totalGross = m.purchaseId.totalGross ?? 0;
  const paidAmount = m.purchaseId.paidAmount ?? 0;
  return {
    totalGross,
    paidAmount,
    remaining: totalGross - paidAmount,
  };
}

export default function StokPage() {
  const [items, setItems] = useState<Material[]>([]);
  const [openings, setOpenings] = useState<StockMovement[]>([]);
  const [consumes, setConsumes] = useState<StockMovement[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [unit, setUnit] = useState("");
  const [category, setCategory] = useState("");
  const [vatRate, setVatRate] = useState("");

  const [openingMaterialId, setOpeningMaterialId] = useState("");
  const [openingExpiry, setOpeningExpiry] = useState("");
  const [openingQty, setOpeningQty] = useState("");
  const [openingPrice, setOpeningPrice] = useState("");
  const [openingDate, setOpeningDate] = useState("");
  const [msg, setMsg] = useState("");
  const [msgError, setMsgError] = useState(false);
  const [usedDraft, setUsedDraft] = useState<Record<string, string>>({});
  const [usedMonth, setUsedMonth] = useState<Record<string, string>>({});
  const [usedRowError, setUsedRowError] = useState<Record<string, string>>({});
  const [usedBusy, setUsedBusy] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameEditKey, setNameEditKey] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [materialCodeDraft, setMaterialCodeDraft] = useState("");
  const [nameBusy, setNameBusy] = useState(false);
  const [editDraft, setEditDraft] = useState({
    date: "",
    code: "",
    expiryDate: "",
    qty: "",
    unitPrice: "",
  });
  const [editBusy, setEditBusy] = useState(false);
  const [editingConsumeId, setEditingConsumeId] = useState<string | null>(null);
  const [consumeDraft, setConsumeDraft] = useState({ month: "", qty: "" });
  const [consumeBusy, setConsumeBusy] = useState(false);

  async function load() {
    const [matRes, openRes, useRes] = await Promise.all([
      fetch("/api/materials"),
      fetch("/api/stock-movements?type=opening,purchase&limit=500"),
      fetch("/api/stock-movements?type=consume&limit=500"),
    ]);
    const matData = await readJsonBody<Material[]>(matRes);
    const openData = await readJsonBody<StockMovement[]>(openRes);
    const useData = await readJsonBody<StockMovement[]>(useRes);
    if (matRes.ok && matData) setItems(matData);
    if (openRes.ok && openData) setOpenings(openData);
    if (useRes.ok && useData) setConsumes(useData);
  }

  useEffect(() => {
    load();
  }, []);

  const usedByOpening = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of consumes) {
      const src = c.sourceMovementId ? String(c.sourceMovementId) : "";
      if (!src) continue;
      map.set(src, (map.get(src) ?? 0) + Math.abs(c.qty));
    }
    return map;
  }, [consumes]);

  const consumesByOpening = useMemo(() => {
    const map = new Map<string, StockMovement[]>();
    for (const c of consumes) {
      const src = c.sourceMovementId ? String(c.sourceMovementId) : "";
      if (!src) continue;
      const list = map.get(src) ?? [];
      list.push(c);
      map.set(src, list);
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );
    }
    return map;
  }, [consumes]);

  const openingsByMaterial = useMemo(() => {
    const map = new Map<string, StockMovement[]>();
    for (const mov of openings) {
      const id = materialIdOf(mov);
      const list = map.get(id) ?? [];
      list.push(mov);
      map.set(id, list);
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );
    }
    return map;
  }, [openings]);

  /** Aynı isim = tek accordion; alt satırlar tarih + kod */
  const stockGroups = useMemo(() => {
    const byName = new Map<
      string,
      {
        key: string;
        name: string;
        materials: Material[];
      }
    >();

    for (const m of items) {
      const key = m.name.trim().toLocaleLowerCase("tr-TR");
      const g = byName.get(key);
      if (g) g.materials.push(m);
      else byName.set(key, { key, name: m.name.trim(), materials: [m] });
    }

    return Array.from(byName.values())
      .map((g) => {
        const materials = g.materials;
        const qtyOnHand = materials.reduce((s, m) => s + m.qtyOnHand, 0);
        const unit = materials[0]?.unit ?? "";
        const category = materials[0]?.category ?? "";
        const vatRate = materials[0]?.vatRate ?? 0;
        const lastPurchasePrice = Math.max(
          ...materials.map((m) => m.lastPurchasePrice),
          0
        );

        const rows = materials
          .flatMap((m) =>
            (openingsByMaterial.get(m._id) ?? []).map((mov) => {
              const used = usedByOpening.get(mov._id) ?? 0;
              const remaining = Math.max(0, mov.qty - used);
              const vat = mov.vatRate ?? m.vatRate ?? 0;
              const vatLine = remaining * vatAmount(mov.unitPrice, vat);
              const valueGross = remaining * grossFromNet(mov.unitPrice, vat);
              return {
                ...mov,
                code: mov.code?.trim() || m.code?.trim() || "—",
                unit: m.unit,
                materialId: m._id,
                originalQty: mov.qty,
                usedQty: used,
                remainingQty: remaining,
                vatRate: vat,
                vatLine,
                valueGross,
                supplierName: partyNameOf(mov),
                invoiceNo: invoiceOf(mov),
                purchaseMoney: purchaseTotalsOf(mov),
              };
            })
          )
          .sort(
            (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
          );

        /** Kalanı olanlar + kullanımı olanlar (yanlış kullanımı düzeltebilsin) */
        const visibleRows = rows.filter(
          (r) => r.remainingQty > 0.0001 || r.usedQty > 0.0001
        );

        const codes = [
          ...new Set(
            [
              ...rows.map((r) => r.code),
              ...materials.map((m) => m.code?.trim() ?? ""),
            ].filter((c) => c && c !== "—")
          ),
        ];

        const entryValue = visibleRows.reduce(
          (sum, r) => sum + r.valueGross,
          0
        );

        return {
          ...g,
          materials,
          qtyOnHand,
          unit,
          category,
          vatRate,
          lastPurchasePrice,
          codes,
          rows: visibleRows,
          entryValue,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "tr"));
  }, [items, openingsByMaterial, usedByOpening]);

  async function addMaterial(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setMsgError(true);
      setMsg("Hammadde adı zorunlu");
      return;
    }
    if (!code.trim()) {
      setMsgError(true);
      setMsg("Ürün kodu zorunlu");
      return;
    }
    if (!unit) {
      setMsgError(true);
      setMsg("Birim zorunlu");
      return;
    }
    if (!category) {
      setMsgError(true);
      setMsg("Kategori zorunlu");
      return;
    }
    if (vatRate === "") {
      setMsgError(true);
      setMsg("KDV zorunlu");
      return;
    }
    const res = await fetch("/api/materials", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        code: code.trim(),
        unit,
        category,
        vatRate: Number(vatRate),
      }),
    });
    if (!res.ok) {
      setMsgError(true);
      setMsg("Hammadde eklenemedi");
      return;
    }
    setName("");
    setCode("");
    setUnit("");
    setCategory("");
    setVatRate("");
    setMsgError(false);
    setMsg("Hammadde eklendi");
    load();
  }

  async function addOpening(e: React.FormEvent) {
    e.preventDefault();
    if (!openingMaterialId) {
      setMsgError(true);
      setMsg("Hammadde seçimi zorunlu");
      return;
    }
    if (!openingDate.trim()) {
      setMsgError(true);
      setMsg("Giriş tarihi zorunlu");
      return;
    }
    if (openingQty === "" || Number(openingQty) <= 0) {
      setMsgError(true);
      setMsg("Miktar zorunlu ve 0’dan büyük olmalı");
      return;
    }
    if (openingPrice === "" || Number(openingPrice) < 0 || Number.isNaN(Number(openingPrice))) {
      setMsgError(true);
      setMsg("Birim fiyat zorunlu");
      return;
    }
    const mat = items.find((x) => x._id === openingMaterialId);
    const res = await fetch("/api/stock-movements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        materialId: openingMaterialId,
        type: "opening",
        qty: Number(openingQty),
        unitPrice: Number(openingPrice),
        date: dateInputToIso(openingDate),
        code: mat?.code?.trim() ?? "",
        expiryDate: openingExpiry
          ? dateInputToIso(openingExpiry)
          : undefined,
        note: "Açılış stoğu",
      }),
    });
    const data = await readJsonBody(res);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(data, "Açılış girilemedi"));
      return;
    }
    setOpeningMaterialId("");
    setOpeningQty("");
    setOpeningPrice("");
    setOpeningExpiry("");
    setOpeningDate("");
    setMsgError(false);
    setMsg("Açılış stoğu kaydedildi");
    load();
  }

  async function saveMaterialCard(
    materials: Material[],
    singleCode: boolean
  ) {
    const nextName = nameDraft.trim();
    if (!nextName) {
      setMsgError(true);
      setMsg("Hammadde adı zorunlu");
      return;
    }
    setNameBusy(true);
    let failed = false;
    for (const m of materials) {
      const body: { name: string; code?: string } = { name: nextName };
      if (singleCode) body.code = materialCodeDraft.trim();
      const res = await fetch(`/api/materials/${m._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) failed = true;
    }
    setNameBusy(false);
    if (failed) {
      setMsgError(true);
      setMsg("Hammadde güncellenemedi");
      return;
    }
    setNameEditKey(null);
    setMsgError(false);
    setMsg("Hammadde güncellendi");
    load();
  }

  function toggle(id: string) {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function materialLabel(m: Material) {
    const c = m.code?.trim();
    return c ? `${c} — ${m.name}` : m.name;
  }

  async function submitUsed(
    rowId: string,
    materialId: string,
    unit: string,
    code: string,
    remainingQty: number,
    e: React.FormEvent
  ) {
    e.preventDefault();
    const qty = Number(usedDraft[rowId] ?? "");
    const month = usedMonth[rowId] || currentMonthInput();
    if (!month) {
      setUsedRowError((prev) => ({
        ...prev,
        [rowId]: "Kullanım ayı seç",
      }));
      setMsgError(true);
      setMsg("Kullanım ayı seç");
      return;
    }
    if (!(qty > 0)) {
      setUsedRowError((prev) => ({
        ...prev,
        [rowId]: "Kullanılan miktar gir",
      }));
      setMsgError(true);
      setMsg("Kullanılan miktar gir");
      return;
    }
    if (qty > remainingQty + 0.0001) {
      const err = `Kalan miktardan fazla olamaz (kalan: ${formatQty(remainingQty, unit)})`;
      setUsedRowError((prev) => ({ ...prev, [rowId]: err }));
      setMsgError(true);
      setMsg(err);
      return;
    }
    setUsedRowError((prev) => ({ ...prev, [rowId]: "" }));
    setUsedBusy(rowId);
    const res = await fetch("/api/stock-movements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        materialId,
        type: "consume",
        qty,
        date: monthInputToIso(month),
        code: code === "—" ? "" : code,
        sourceMovementId: rowId,
        note: `Manuel kullanım (${month})`,
      }),
    });
    const data = await readJsonBody(res);
    setUsedBusy(null);
    if (!res.ok) {
      const err = jsonErrorMessage(data, "Kullanım kaydedilemedi");
      setUsedRowError((prev) => ({ ...prev, [rowId]: err }));
      setMsgError(true);
      setMsg(err);
      return;
    }
    setUsedDraft((prev) => ({ ...prev, [rowId]: "" }));
    setUsedMonth((prev) => ({ ...prev, [rowId]: currentMonthInput() }));
    setUsedRowError((prev) => ({ ...prev, [rowId]: "" }));
    setMsgError(false);
    setMsg(`${qty} ${unit} kullanıldı (${month})`);
    load();
  }

  function onUsedChange(rowId: string, value: string, remainingQty: number, unit: string) {
    setUsedDraft((prev) => ({ ...prev, [rowId]: value }));
    if (value === "") {
      setUsedRowError((prev) => ({ ...prev, [rowId]: "" }));
      return;
    }
    const qty = Number(value);
    if (Number.isNaN(qty) || qty < 0) {
      setUsedRowError((prev) => ({
        ...prev,
        [rowId]: "Geçerli bir miktar gir",
      }));
      return;
    }
    if (qty > remainingQty + 0.0001) {
      setUsedRowError((prev) => ({
        ...prev,
        [rowId]: `Kalan miktardan fazla olamaz (kalan: ${formatQty(remainingQty, unit)})`,
      }));
      return;
    }
    setUsedRowError((prev) => ({ ...prev, [rowId]: "" }));
  }

  function consumeMonthOf(c: StockMovement) {
    return toDateInputValue(c.date).slice(0, 7);
  }

  function startEditConsume(c: StockMovement) {
    setEditingConsumeId(c._id);
    setConsumeDraft({
      month: consumeMonthOf(c) || currentMonthInput(),
      qty: String(Math.abs(c.qty)),
    });
  }

  function cancelEditConsume() {
    setEditingConsumeId(null);
    setConsumeDraft({ month: "", qty: "" });
  }

  async function saveConsumeEdit() {
    if (!editingConsumeId) return;
    if (!consumeDraft.month.trim()) {
      setMsgError(true);
      setMsg("Kullanım ayı seç");
      return;
    }
    const qty = Number(consumeDraft.qty);
    if (!(qty > 0) || Number.isNaN(qty)) {
      setMsgError(true);
      setMsg("Geçerli miktar gir");
      return;
    }
    setConsumeBusy(true);
    const res = await fetch(`/api/stock-movements/${editingConsumeId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: consumeDraft.month,
        qty,
      }),
    });
    const data = await readJsonBody(res);
    setConsumeBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(data, "Kullanım güncellenemedi"));
      return;
    }
    setMsgError(false);
    setMsg("Kullanım güncellendi");
    cancelEditConsume();
    load();
  }

  async function removeConsume(c: StockMovement, unit: string) {
    if (
      !window.confirm(
        `${formatQty(Math.abs(c.qty), unit)} kullanım silinsin mi? Stok geri yazılır.`
      )
    ) {
      return;
    }
    setConsumeBusy(true);
    const res = await fetch(`/api/stock-movements/${c._id}`, {
      method: "DELETE",
    });
    const data = await readJsonBody(res);
    setConsumeBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(data, "Kullanım silinemedi"));
      return;
    }
    if (editingConsumeId === c._id) cancelEditConsume();
    setMsgError(false);
    setMsg("Kullanım silindi — stok geri yazıldı");
    load();
  }

  function detailHref(nameKey: string) {
    return `/stok/${encodeURIComponent(nameKey)}`;
  }

  function startEdit(r: {
    _id: string;
    date: string;
    code: string;
    expiryDate?: string;
    originalQty: number;
    unitPrice: number;
  }) {
    setEditingId(r._id);
    setEditDraft({
      date: toDateInputValue(r.date),
      code: r.code === "—" ? "" : r.code,
      expiryDate: toDateInputValue(r.expiryDate),
      qty: String(r.originalQty),
      unitPrice: String(r.unitPrice),
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setEditBusy(false);
  }

  async function saveEdit(rowId: string, usedQty: number) {
    if (!editDraft.date.trim()) {
      setMsgError(true);
      setMsg("Giriş tarihi zorunlu");
      return;
    }
    const qty = Number(editDraft.qty);
    const unitPrice = Number(editDraft.unitPrice);
    if (!(qty > 0)) {
      setMsgError(true);
      setMsg("Miktar zorunlu ve 0’dan büyük olmalı");
      return;
    }
    if (editDraft.unitPrice === "" || Number.isNaN(unitPrice) || unitPrice < 0) {
      setMsgError(true);
      setMsg("Birim fiyat zorunlu");
      return;
    }
    if (qty + 0.0001 < usedQty) {
      setMsgError(true);
      setMsg(
        `Giriş miktarı kullanılanın altına inemez (kullanılan: ${usedQty})`
      );
      return;
    }

    setEditBusy(true);
    const res = await fetch(`/api/stock-movements/${rowId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: dateInputToIso(editDraft.date),
        qty,
        unitPrice,
        code: editDraft.code.trim(),
        expiryDate: editDraft.expiryDate
          ? dateInputToIso(editDraft.expiryDate)
          : null,
      }),
    });
    const data = await readJsonBody(res);
    setEditBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(data, "Satır güncellenemedi"));
      return;
    }
    setEditingId(null);
    setMsgError(false);
    setMsg("Satır güncellendi");
    load();
  }

  return (
    <div>
      <PageHeader
        title="Stok"
        description="Açılış manuel; alım/çıkış hareketleri. Maliyet = son alım."
        actions={
          <Link
            href={`/stok/rapor?month=${encodeURIComponent(currentMonthInput())}`}
            className={btnGhost}
          >
            Aylık çıktı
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

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <h3 className="mb-3 rounded-md bg-[#1f6b4a] px-3 py-1.5 text-sm font-semibold text-white">
            Yeni hammadde
          </h3>
          <form onSubmit={addMaterial} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Field label="Ad">
                <input
                  className={inputClass}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </Field>
              <Field label="Ürün kodu">
                <input
                  className={inputClass}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="örn. HAM-001"
                  required
                />
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Birim">
                <select
                  className={inputClass}
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  required
                >
                  <option value="">Seç</option>
                  {["kg", "lt", "adet", "paket", "koli"].map((u) => (
                    <option key={u} value={u}>
                      {upperTr(u)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Kategori">
                <select
                  className={inputClass}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  required
                >
                  <option value="">Seç</option>
                  {MATERIAL_CATEGORY_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="KDV">
                <select
                  className={inputClass}
                  value={vatRate}
                  onChange={(e) => setVatRate(e.target.value)}
                  required
                >
                  <option value="">Seç</option>
                  <option value={0.13}>%13</option>
                  <option value={0.24}>%24</option>
                  <option value={0}>%0</option>
                </select>
              </Field>
            </div>
            <button className={btnPrimary} type="submit">
              Ekle
            </button>
          </form>
        </Panel>

        <Panel>
          <h3 className="mb-3 rounded-md bg-[#9a6412] px-3 py-1.5 text-sm font-semibold text-white">
            Açılış stoğu
          </h3>
          <form onSubmit={addOpening} className="space-y-3">
            <Field label="Hammadde">
              <SearchableSelect
                required
                placeholder="Kod veya isim yaz…"
                value={openingMaterialId}
                onChange={(id) => {
                  setOpeningMaterialId(id);
                }}
                options={items.map((m) => ({
                  value: m._id,
                  label: materialLabel(m),
                  keywords: `${m.code ?? ""} ${m.name}`,
                }))}
              />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Giriş tarihi">
                <input
                  className={inputClass}
                  type="date"
                  value={openingDate}
                  onChange={(e) => setOpeningDate(e.target.value)}
                  required
                />
              </Field>
              <Field label="Son kullanma tarihi">
                <input
                  className={inputClass}
                  type="date"
                  value={openingExpiry}
                  onChange={(e) => setOpeningExpiry(e.target.value)}
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Miktar">
                <input
                  className={inputClass}
                  type="number"
                  step="any"
                  value={openingQty}
                  onChange={(e) => setOpeningQty(e.target.value)}
                  required
                />
              </Field>
              <Field label="Birim fiyat (net EUR)">
                <input
                  className={inputClass}
                  type="number"
                  step="any"
                  min="0"
                  value={openingPrice}
                  onChange={(e) => setOpeningPrice(e.target.value)}
                  required
                />
              </Field>
            </div>
            <button className={btnPrimary} type="submit">
              Kaydet
            </button>
          </form>
        </Panel>
      </div>

      <Panel className="mt-4">
        <div className="space-y-2">
          {stockGroups.map((g) => {
            const isOpen = !!expanded[g.key];

            return (
              <div
                key={g.key}
                className="overflow-hidden rounded border border-(--line)"
              >
                <div className="flex flex-wrap items-center gap-3 bg-[#e7f3ec] px-3 py-3 text-sm text-[#143d2b]">
                  <button
                    type="button"
                    onClick={() => toggle(g.key)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left hover:opacity-90"
                  >
                    <span className="w-4 shrink-0 opacity-70">
                      {isOpen ? "▾" : "▸"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{g.name}</div>
                      <div className="mt-0.5 text-xs opacity-80">
                        {g.category} · KDV %{Math.round(g.vatRate * 100)} · son
                        alım {formatEur(g.lastPurchasePrice)}
                        {g.codes.length ? ` · ${g.codes.length} kod` : null}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div>{formatQty(g.qtyOnHand, g.unit)}</div>
                      <div className="font-medium">
                        {formatEur(g.entryValue)}
                      </div>
                    </div>
                  </button>

                  {nameEditKey === g.key ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        className={`${inputClass} w-44`}
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        aria-label="Hammadde adı"
                      />
                      {g.materials.length === 1 ? (
                        <input
                          className={`${inputClass} w-28`}
                          value={materialCodeDraft}
                          onChange={(e) => setMaterialCodeDraft(e.target.value)}
                          aria-label="Ürün kodu"
                          placeholder="Kod"
                        />
                      ) : null}
                      <button
                        type="button"
                        className={`${btnPrimary} px-2 py-1 text-xs`}
                        disabled={nameBusy}
                        onClick={() =>
                          saveMaterialCard(g.materials, g.materials.length === 1)
                        }
                      >
                        Kaydet
                      </button>
                      <button
                        type="button"
                        className={`${btnGhost} px-2 py-1 text-xs`}
                        disabled={nameBusy}
                        onClick={() => setNameEditKey(null)}
                      >
                        İptal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className={`${btnGhost} shrink-0 px-2 py-1 text-xs`}
                      onClick={() => {
                        setNameEditKey(g.key);
                        setNameDraft(g.name);
                        setMaterialCodeDraft(g.materials[0]?.code?.trim() ?? "");
                      }}
                    >
                      Ad / kod
                    </button>
                  )}
                  <Link
                    href={detailHref(g.key)}
                    className="shrink-0 text-sm underline underline-offset-2 hover:text-(--accent)"
                  >
                    ayrıntılar
                  </Link>
                </div>

                {isOpen ? (
                  <div className="border-t border-(--line) bg-[#f4f6f5] px-2 py-2">
                    {g.rows.length ? (
                      <table className="w-full table-fixed text-left text-sm">
                        <colgroup>
                          <col style={{ width: "11%" }} />
                          <col style={{ width: "7%" }} />
                          <col style={{ width: "7%" }} />
                          <col style={{ width: "16%" }} />
                          <col style={{ width: "9%" }} />
                          <col style={{ width: "9%" }} />
                          <col style={{ width: "8%" }} />
                          <col style={{ width: "9%" }} />
                          <col style={{ width: "18%" }} />
                          <col style={{ width: "6%" }} />
                        </colgroup>
                        <thead className="tone-green text-xs">
                          <tr>
                            <th className="py-1 font-medium">Tarih</th>
                            <th className="py-1 font-medium">Tür</th>
                            <th className="py-1 font-medium">Kod</th>
                            <th className="py-1 font-medium">
                              Tedarikçi / Fatura
                            </th>
                            <th className="py-1 font-medium">Miktar</th>
                            <th className="py-1 font-medium">Birim fiyat</th>
                            <th className="py-1 font-medium">KDV</th>
                            <th className="py-1 font-medium">Değer</th>
                            <th className="py-1 font-medium">Kullanılan (ay)</th>
                            <th className="py-1 font-medium" />
                          </tr>
                        </thead>
                        <tbody>
                          {g.rows.map((r, i) => {
                            const isEditing = editingId === r._id;
                            const draftQty = Number(editDraft.qty);
                            const draftPrice = Number(editDraft.unitPrice);
                            const editRemaining = isEditing
                              ? Math.max(
                                  0,
                                  (Number.isFinite(draftQty)
                                    ? draftQty
                                    : r.originalQty) - r.usedQty
                                )
                              : r.remainingQty;
                            const editNet = isEditing
                              ? Number.isFinite(draftPrice)
                                ? draftPrice
                                : r.unitPrice
                              : r.unitPrice;
                            const editVatLine =
                              editRemaining * vatAmount(editNet, r.vatRate);
                            const editValueGross =
                              editRemaining *
                              grossFromNet(editNet, r.vatRate);

                            return (
                              <tr
                                key={r._id}
                                className={`border-t border-(--line) ${i % 2 === 0 ? "bg-white" : "bg-[#eef1f0]"}`}
                              >
                                <td className="px-0.5 py-1.5 align-middle">
                                  {isEditing ? (
                                    <input
                                      className={`${inputClass} box-border max-w-full min-w-0 w-full px-1.5 py-1 text-xs`}
                                      type="date"
                                      value={editDraft.date}
                                      onChange={(e) =>
                                        setEditDraft((d) => ({
                                          ...d,
                                          date: e.target.value,
                                        }))
                                      }
                                      required
                                    />
                                  ) : (
                                    <span className="whitespace-nowrap">
                                      {formatDateTr(r.date)}
                                    </span>
                                  )}
                                </td>
                                <td className="px-0.5 py-1.5 align-middle text-xs">
                                  {r.type === "purchase" ? "Alım" : "Açılış"}
                                </td>
                                <td className="px-0.5 py-1.5 align-middle">
                                  {isEditing ? (
                                    <input
                                      className={`${inputClass} box-border max-w-full min-w-0 w-full px-1.5 py-1 text-xs`}
                                      value={editDraft.code}
                                      onChange={(e) =>
                                        setEditDraft((d) => ({
                                          ...d,
                                          code: e.target.value,
                                        }))
                                      }
                                    />
                                  ) : (
                                    r.code
                                  )}
                                </td>
                                <td className="px-0.5 py-1.5 align-middle text-xs">
                                  {r.type === "purchase" ? (
                                    <div className="min-w-0">
                                      <div className="truncate font-medium">
                                        {r.supplierName || "—"}
                                      </div>
                                      <div className="truncate text-(--muted)">
                                        {r.invoiceNo
                                          ? `Fatura ${r.invoiceNo}`
                                          : "Fatura —"}
                                      </div>
                                      {r.expiryDate ? (
                                        <div className="truncate text-(--muted)">
                                          SKT {formatDateTr(r.expiryDate)}
                                        </div>
                                      ) : null}
                                      {r.purchaseMoney ? (
                                        <div className="mt-0.5 space-y-0.5 text-[10px] leading-tight text-(--muted)">
                                          <div>
                                            Borç{" "}
                                            {formatEur(r.purchaseMoney.totalGross)}
                                          </div>
                                          <div>
                                            Ödenen{" "}
                                            {formatEur(r.purchaseMoney.paidAmount)}
                                          </div>
                                          <div>
                                            Kalan{" "}
                                            {formatEur(r.purchaseMoney.remaining)}
                                          </div>
                                        </div>
                                      ) : null}
                                    </div>
                                  ) : isEditing ? (
                                    <input
                                      className={`${inputClass} box-border max-w-full min-w-0 w-full px-1.5 py-1 text-xs`}
                                      type="date"
                                      value={editDraft.expiryDate}
                                      onChange={(e) =>
                                        setEditDraft((d) => ({
                                          ...d,
                                          expiryDate: e.target.value,
                                        }))
                                      }
                                      title="SKT"
                                    />
                                  ) : r.expiryDate ? (
                                    <span className="whitespace-nowrap text-(--muted)">
                                      SKT {formatDateTr(r.expiryDate)}
                                    </span>
                                  ) : (
                                    <span className="text-(--muted)">—</span>
                                  )}
                                </td>
                                <td className="px-0.5 py-1.5 align-middle">
                                  {isEditing ? (
                                    <input
                                      className={`${inputClass} box-border max-w-full min-w-0 w-full px-1.5 py-1 text-xs`}
                                      type="number"
                                      step="any"
                                      min={r.usedQty}
                                      value={editDraft.qty}
                                      title={`Kalan: ${formatQty(editRemaining, r.unit)}${r.usedQty > 0 ? ` · Kullanılan: ${formatQty(r.usedQty, r.unit)}` : ""}`}
                                      onChange={(e) =>
                                        setEditDraft((d) => ({
                                          ...d,
                                          qty: e.target.value,
                                        }))
                                      }
                                    />
                                  ) : (
                                    <span className="whitespace-nowrap">
                                      {formatQty(r.remainingQty, r.unit)}
                                      {r.usedQty > 0 ? (
                                        <span className="ml-1 text-xs text-(--muted)">
                                          (giriş {formatQty(r.originalQty)})
                                        </span>
                                      ) : null}
                                    </span>
                                  )}
                                </td>
                                <td className="px-0.5 py-1.5 align-middle">
                                  {isEditing ? (
                                    <input
                                      className={`${inputClass} box-border max-w-full min-w-0 w-full px-1.5 py-1 text-xs`}
                                      type="number"
                                      step="any"
                                      min="0"
                                      value={editDraft.unitPrice}
                                      onChange={(e) =>
                                        setEditDraft((d) => ({
                                          ...d,
                                          unitPrice: e.target.value,
                                        }))
                                      }
                                    />
                                  ) : (
                                    <span className="whitespace-nowrap">
                                      {formatEur(r.unitPrice)}
                                    </span>
                                  )}
                                </td>
                                <td className="px-0.5 py-1.5 align-middle text-(--muted)">
                                  <span className="whitespace-nowrap">
                                    {formatEur(
                                      isEditing ? editVatLine : r.vatLine
                                    )}
                                  </span>
                                </td>
                                <td className="px-0.5 py-1.5 align-middle text-(--muted)">
                                  <span className="whitespace-nowrap">
                                    {formatEur(
                                      isEditing ? editValueGross : r.valueGross
                                    )}
                                  </span>
                                </td>
                                <td className="px-0.5 py-1.5 align-middle">
                                  {isEditing ? (
                                    <span className="text-(--muted)">—</span>
                                  ) : (
                                    <div className="space-y-1.5">
                                      {(consumesByOpening.get(r._id) ?? []).map(
                                        (c) => {
                                          const isConsumeEdit =
                                            editingConsumeId === c._id;
                                          return (
                                            <div
                                              key={c._id}
                                              className="rounded border border-(--line) bg-(--bg) px-1.5 py-1"
                                            >
                                              {isConsumeEdit ? (
                                                <div className="flex min-w-0 flex-col gap-1">
                                                  <input
                                                    className={`${inputClass} box-border max-w-full min-w-0 w-full px-1.5 py-1 text-xs`}
                                                    type="month"
                                                    value={consumeDraft.month}
                                                    onChange={(e) =>
                                                      setConsumeDraft((d) => ({
                                                        ...d,
                                                        month: e.target.value,
                                                      }))
                                                    }
                                                  />
                                                  <div className="flex min-w-0 items-center gap-1">
                                                    <input
                                                      className={`${inputClass} box-border max-w-full min-w-0 flex-1 px-1.5 py-1 text-xs`}
                                                      type="number"
                                                      step="any"
                                                      min="0"
                                                      value={consumeDraft.qty}
                                                      onChange={(e) =>
                                                        setConsumeDraft((d) => ({
                                                          ...d,
                                                          qty: e.target.value,
                                                        }))
                                                      }
                                                    />
                                                    <button
                                                      type="button"
                                                      className={`${btnPrimary} shrink-0 px-2 py-1 text-xs`}
                                                      disabled={consumeBusy}
                                                      onClick={saveConsumeEdit}
                                                    >
                                                      Kaydet
                                                    </button>
                                                    <button
                                                      type="button"
                                                      className={`${btnGhost} shrink-0 px-2 py-1 text-xs`}
                                                      disabled={consumeBusy}
                                                      onClick={cancelEditConsume}
                                                    >
                                                      İptal
                                                    </button>
                                                  </div>
                                                </div>
                                              ) : (
                                                <div className="flex min-w-0 items-center gap-1 text-xs">
                                                  <span className="min-w-0 flex-1 truncate">
                                                    {consumeMonthOf(c) || "—"} ·{" "}
                                                    {formatQty(
                                                      Math.abs(c.qty),
                                                      r.unit
                                                    )}
                                                  </span>
                                                  <button
                                                    type="button"
                                                    title="Kullanımı düzenle"
                                                    aria-label="Kullanımı düzenle"
                                                    className="rounded p-1 text-(--muted) hover:bg-(--accent-soft) hover:text-(--accent)"
                                                    disabled={consumeBusy}
                                                    onClick={() =>
                                                      startEditConsume(c)
                                                    }
                                                  >
                                                    <svg
                                                      xmlns="http://www.w3.org/2000/svg"
                                                      viewBox="0 0 20 20"
                                                      fill="currentColor"
                                                      className="h-3.5 w-3.5"
                                                      aria-hidden
                                                    >
                                                      <path d="M2.695 14.763l-1.262 3.154a.5.5 0 00.65.65l3.155-1.262a4 4 0 001.343-.885L17.5 5.5a2.121 2.121 0 00-3-3L3.58 13.42a4 4 0 00-.885 1.343z" />
                                                    </svg>
                                                  </button>
                                                  <button
                                                    type="button"
                                                    title="Kullanımı sil"
                                                    aria-label="Kullanımı sil"
                                                    className="rounded p-1 text-red-700 hover:bg-red-50"
                                                    disabled={consumeBusy}
                                                    onClick={() =>
                                                      removeConsume(c, r.unit)
                                                    }
                                                  >
                                                    <svg
                                                      xmlns="http://www.w3.org/2000/svg"
                                                      viewBox="0 0 20 20"
                                                      fill="currentColor"
                                                      className="h-3.5 w-3.5"
                                                      aria-hidden
                                                    >
                                                      <path
                                                        fillRule="evenodd"
                                                        d="M8.75 1A2.75 2.75 0 006 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 10.23 1.482l.149-.022.341 10.174A1.75 1.75 0 006.105 16.5h7.79a1.75 1.75 0 001.75-1.875l.341-10.174.149.022a.75.75 0 00.23-1.482A41.03 41.03 0 0014 4.193V3.75A2.75 2.75 0 0011.25 1h-2.5zM10 4c.784 0 1.569.042 2.35.124V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.374A41.13 41.13 0 0110 4zM8.58 7.72a.75.75 0 00-1.5.06l.3 7.5a.75.75 0 101.5-.06l-.3-7.5zm4.34.06a.75.75 0 10-1.5-.06l-.3 7.5a.75.75 0 101.5.06l.3-7.5z"
                                                        clipRule="evenodd"
                                                      />
                                                    </svg>
                                                  </button>
                                                </div>
                                              )}
                                            </div>
                                          );
                                        }
                                      )}
                                      <form
                                        className="flex min-w-0 flex-col gap-1"
                                        onSubmit={(e) =>
                                          submitUsed(
                                            r._id,
                                            r.materialId,
                                            r.unit,
                                            r.code,
                                            r.remainingQty,
                                            e
                                          )
                                        }
                                      >
                                        <input
                                          className={`${inputClass} box-border max-w-full min-w-0 w-full px-1.5 py-1 text-xs`}
                                          type="month"
                                          title="Kullanım ayı"
                                          aria-label="Kullanım ayı"
                                          disabled={r.remainingQty <= 0}
                                          value={
                                            usedMonth[r._id] ??
                                            currentMonthInput()
                                          }
                                          onChange={(e) =>
                                            setUsedMonth((prev) => ({
                                              ...prev,
                                              [r._id]: e.target.value,
                                            }))
                                          }
                                          required
                                        />
                                        <div className="flex min-w-0 items-center gap-1">
                                          <input
                                            className={`${inputClass} box-border max-w-full min-w-0 flex-1 px-1.5 py-1 text-xs ${usedRowError[r._id] ? "border-red-500" : ""}`}
                                            type="number"
                                            step="any"
                                            min="0"
                                            max={r.remainingQty}
                                            placeholder={upperTr(r.unit)}
                                            disabled={r.remainingQty <= 0}
                                            value={usedDraft[r._id] ?? ""}
                                            onChange={(e) =>
                                              onUsedChange(
                                                r._id,
                                                e.target.value,
                                                r.remainingQty,
                                                r.unit
                                              )
                                            }
                                            aria-invalid={!!usedRowError[r._id]}
                                          />
                                          <button
                                            className={`${btnPrimary} shrink-0 px-2 py-1`}
                                            type="submit"
                                            disabled={
                                              usedBusy === r._id ||
                                              r.remainingQty <= 0 ||
                                              !!usedRowError[r._id]
                                            }
                                          >
                                            Gir
                                          </button>
                                        </div>
                                      </form>
                                      {usedRowError[r._id] ? (
                                        <p className="mt-1 text-xs text-red-700">
                                          {usedRowError[r._id]}
                                        </p>
                                      ) : null}
                                    </div>
                                  )}
                                </td>
                                <td className="py-1.5 pl-2 align-middle">
                                  {isEditing ? (
                                    <div className="flex items-center gap-0.5">
                                      <button
                                        type="button"
                                        title="Kaydet"
                                        aria-label="Kaydet"
                                        className="rounded p-1.5 text-(--accent) hover:bg-(--accent-soft)"
                                        disabled={editBusy}
                                        onClick={() =>
                                          saveEdit(r._id, r.usedQty)
                                        }
                                      >
                                        <svg
                                          xmlns="http://www.w3.org/2000/svg"
                                          viewBox="0 0 20 20"
                                          fill="currentColor"
                                          className="h-4 w-4"
                                          aria-hidden
                                        >
                                          <path
                                            fillRule="evenodd"
                                            d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z"
                                            clipRule="evenodd"
                                          />
                                        </svg>
                                      </button>
                                      <button
                                        type="button"
                                        title="İptal"
                                        aria-label="İptal"
                                        className="rounded p-1.5 text-(--muted) hover:bg-(--bg)"
                                        disabled={editBusy}
                                        onClick={cancelEdit}
                                      >
                                        <svg
                                          xmlns="http://www.w3.org/2000/svg"
                                          viewBox="0 0 20 20"
                                          fill="currentColor"
                                          className="h-4 w-4"
                                          aria-hidden
                                        >
                                          <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
                                        </svg>
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      title="Düzenle"
                                      aria-label="Düzenle"
                                      className="rounded p-1.5 text-(--muted) hover:bg-(--accent-soft) hover:text-(--accent)"
                                      onClick={() => startEdit(r)}
                                    >
                                      <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        viewBox="0 0 20 20"
                                        fill="currentColor"
                                        className="h-4 w-4"
                                        aria-hidden
                                      >
                                        <path d="M2.695 14.763l-1.262 3.154a.5.5 0 00.65.65l3.155-1.262a4 4 0 001.343-.885L17.5 5.5a2.121 2.121 0 00-3-3L3.58 13.42a4 4 0 00-.885 1.343z" />
                                      </svg>
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="border-t border-(--line) font-medium">
                            <td className="py-1.5" colSpan={6}>
                              Toplam
                            </td>
                            <td className="py-1.5">
                              {formatEur(g.entryValue)}
                            </td>
                            <td colSpan={2} />
                          </tr>
                        </tfoot>
                      </table>
                    ) : (
                      <p className="py-2 text-sm text-(--muted)">
                        Açılış girişi yok.
                      </p>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
          {!stockGroups.length ? (
            <p className="py-6 text-center text-sm text-(--muted)">
              Henüz hammadde yok.
            </p>
          ) : null}
        </div>
      </Panel>
    </div>
  );
}
