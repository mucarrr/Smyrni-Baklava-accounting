"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  PageHeader,
  Panel,
  Field,
  inputClass,
  btnPrimary,
} from "@/components/ui/primitives";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import {
  formatEur,
  formatQty,
  formatDateTr,
  dateInputToIso,
} from "@/lib/utils";
import { grossFromNet, vatAmount } from "@/lib/vat";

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
};

function materialIdOf(m: StockMovement): string {
  if (typeof m.materialId === "string") return m.materialId;
  return String(m.materialId._id);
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
  const [usedRowError, setUsedRowError] = useState<Record<string, string>>({});
  const [usedBusy, setUsedBusy] = useState<string | null>(null);

  async function load() {
    const [matRes, openRes, useRes] = await Promise.all([
      fetch("/api/materials"),
      fetch("/api/stock-movements?type=opening&limit=500"),
      fetch("/api/stock-movements?type=consume&limit=500"),
    ]);
    if (matRes.ok) setItems(await matRes.json());
    if (openRes.ok) setOpenings(await openRes.json());
    if (useRes.ok) setConsumes(await useRes.json());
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
              };
            })
          )
          .sort(
            (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
          );

        /** Stok listesinde kalan > 0; ayrıntıda hepsi görünür */
        const visibleRows = rows.filter((r) => r.remainingQty > 0.0001);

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
    const data = await res.json();
    if (!res.ok) {
      setMsgError(true);
      setMsg(data.error ?? "Açılış girilemedi");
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
        date: new Date().toISOString(),
        code: code === "—" ? "" : code,
        sourceMovementId: rowId,
        note: "Manuel kullanım",
      }),
    });
    const data = await res.json();
    setUsedBusy(null);
    if (!res.ok) {
      const err = data.error ?? "Kullanım kaydedilemedi";
      setUsedRowError((prev) => ({ ...prev, [rowId]: err }));
      setMsgError(true);
      setMsg(err);
      return;
    }
    setUsedDraft((prev) => ({ ...prev, [rowId]: "" }));
    setUsedRowError((prev) => ({ ...prev, [rowId]: "" }));
    setMsgError(false);
    setMsg(`${qty} ${unit} kullanıldı`);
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

  function detailHref(nameKey: string) {
    return `/stok/${encodeURIComponent(nameKey)}`;
  }

  return (
    <div>
      <PageHeader
        title="Stok"
        description="Açılış manuel; alım/çıkış hareketleri. Maliyet = son alım."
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
          <h3 className="mb-3 font-medium">Yeni hammadde</h3>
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
                      {u}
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
                  {["baklava", "lokum", "ambalaj", "ticari", "diger"].map(
                    (c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    )
                  )}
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
          <h3 className="mb-3 font-medium">Açılış stoğu</h3>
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
                <div className="flex flex-wrap items-center gap-3 bg-(--accent-soft) px-3 py-3 text-sm">
                  <button
                    type="button"
                    onClick={() => toggle(g.key)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left hover:opacity-90"
                  >
                    <span className="w-4 shrink-0 text-(--muted)">
                      {isOpen ? "▾" : "▸"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{g.name}</div>
                      <div className="mt-0.5 text-xs text-(--muted)">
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

                  <Link
                    href={detailHref(g.key)}
                    className="shrink-0 text-sm underline underline-offset-2 hover:text-(--accent)"
                  >
                    ayrıntılar
                  </Link>
                </div>

                {isOpen ? (
                  <div className="border-t border-(--line) bg-[#f4f6f5] px-3 py-2">
                    {g.rows.length ? (
                      <table className="w-full text-left text-sm">
                        <thead className="text-xs text-(--muted)">
                          <tr>
                            <th className="py-1 font-medium">Tarih</th>
                            <th className="py-1 font-medium">Kod</th>
                            <th className="py-1 font-medium">SKT</th>
                            <th className="py-1 font-medium">Miktar</th>
                            <th className="py-1 font-medium">Birim fiyat</th>
                            <th className="py-1 font-medium">KDV tutarı</th>
                            <th className="py-1 font-medium">Değer (KDV’li)</th>
                            <th className="py-1 font-medium">Kullanılan</th>
                          </tr>
                        </thead>
                        <tbody>
                          {g.rows.map((r, i) => (
                            <tr
                              key={r._id}
                              className={`border-t border-(--line) ${i % 2 === 0 ? "bg-white" : "bg-[#eef1f0]"}`}
                            >
                              <td className="py-1.5">
                                {formatDateTr(r.date)}
                              </td>
                              <td className="py-1.5">{r.code}</td>
                              <td className="py-1.5">
                                {r.expiryDate
                                  ? formatDateTr(r.expiryDate)
                                  : "—"}
                              </td>
                              <td className="py-1.5">
                                {formatQty(r.remainingQty, r.unit)}
                                {r.usedQty > 0 ? (
                                  <span className="ml-1 text-xs text-(--muted)">
                                    (giriş {formatQty(r.originalQty)})
                                  </span>
                                ) : null}
                              </td>
                              <td className="py-1.5">
                                {formatEur(r.unitPrice)}
                              </td>
                              <td className="py-1.5">{formatEur(r.vatLine)}</td>
                              <td className="py-1.5">
                                {formatEur(r.valueGross)}
                              </td>
                              <td className="py-1.5">
                                <div className="min-w-40">
                                  <form
                                    className="flex items-center gap-1.5"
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
                                      className={`${inputClass} w-20 py-1 ${usedRowError[r._id] ? "border-red-500" : ""}`}
                                      type="number"
                                      step="any"
                                      min="0"
                                      max={r.remainingQty}
                                      placeholder={r.unit}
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
                                    <span className="text-xs text-(--muted)">
                                      {r.unit}
                                    </span>
                                    <button
                                      className={btnPrimary}
                                      type="submit"
                                      disabled={
                                        usedBusy === r._id ||
                                        r.remainingQty <= 0 ||
                                        !!usedRowError[r._id]
                                      }
                                    >
                                      Gir
                                    </button>
                                  </form>
                                  {usedRowError[r._id] ? (
                                    <p className="mt-1 text-xs text-red-700">
                                      {usedRowError[r._id]}
                                    </p>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="border-t border-(--line) font-medium">
                            <td className="py-1.5" colSpan={6}>
                              Toplam
                            </td>
                            <td className="py-1.5">
                              {formatEur(g.entryValue)}
                            </td>
                            <td />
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
