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
import { formatEur } from "@/lib/utils";
import { grossFromNet } from "@/lib/vat";
import { useRegisterShare } from "@/components/share/ShareContext";
import { readJsonBody } from "@/lib/http";

const PRODUCT_UNIT_OPTIONS = [
  "büyük tepsi",
  "mini tepsi",
  "küçük tepsi",
  "yuvarlak tepsi",
  "mini yuvarlak tepsi",
  "kg",
  "adet",
] as const;

const PRODUCT_CATEGORY_OPTIONS = [
  "BAKLAVA",
  "LOKUM",
  "SÜTLÜ TATLILAR",
  "DONDURMA",
  "ÇIKOLATA",
  "TİCARİ MALLAR",
] as const;

type Material = { _id: string; name: string; unit: string };
type Product = {
  _id: string;
  name: string;
  category: string;
  unit: string;
  defaultSalePrice: number;
  vatRate?: number;
};
type RecipeLine = { materialId: string; qty: number };
type Recipe = {
  _id: string;
  productId: string;
  wastePercent?: number;
  lines: RecipeLine[];
};

function emptyLine(): RecipeLine {
  return { materialId: "", qty: 0 };
}

export default function UrunlerPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<string>("BAKLAVA");
  const [unit, setUnit] = useState<string>("büyük tepsi");
  const [defaultSalePrice, setDefaultSalePrice] = useState("");
  const [vatRate, setVatRate] = useState(0.13);
  const [recipeProductId, setRecipeProductId] = useState("");
  const [draftLines, setDraftLines] = useState<RecipeLine[]>([emptyLine()]);
  const [wastePercent, setWastePercent] = useState("0");
  const [msg, setMsg] = useState("");
  const [msgError, setMsgError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({
    name: "",
    category: "BAKLAVA",
    unit: "büyük tepsi",
    defaultSalePrice: "",
    vatRate: 0.13,
  });
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load() {
    const [p, m] = await Promise.all([
      fetch("/api/products").then((r) => readJsonBody(r)),
      fetch("/api/materials").then((r) => readJsonBody<Material[]>(r)),
    ]);
    const pData = (p ?? {}) as { products?: Product[]; recipes?: Recipe[] };
    setProducts(pData.products ?? []);
    setRecipes(
      (pData.recipes ?? []).map((r: Recipe) => ({
        ...r,
        productId: String(r.productId),
        lines: (r.lines ?? []).map((l) => ({
          materialId: String(l.materialId),
          qty: l.qty,
        })),
      }))
    );
    setMaterials(m ?? []);
  }

  useEffect(() => {
    load();
  }, []);

  function selectRecipeProduct(productId: string) {
    setRecipeProductId(productId);
    if (!productId) {
      setDraftLines([emptyLine()]);
      setWastePercent("0");
      return;
    }
    const existing = recipes.find((r) => r.productId === productId);
    if (existing?.lines?.length) {
      setDraftLines(
        existing.lines.map((l) => ({
          materialId: l.materialId,
          qty: l.qty,
        }))
      );
      setWastePercent(String(existing.wastePercent ?? 0));
    } else {
      setDraftLines([emptyLine()]);
      setWastePercent("0");
    }
  }

  async function addProduct(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        category,
        unit,
        defaultSalePrice: Number(defaultSalePrice || 0),
        vatRate,
      }),
    });
    if (!res.ok) {
      setMsgError(true);
      setMsg("Ürün eklenemedi");
      return;
    }
    setName("");
    setDefaultSalePrice("");
    setVatRate(0.13);
    setMsgError(false);
    setMsg("Ürün eklendi");
    load();
  }

  async function saveRecipe(e: React.FormEvent) {
    e.preventDefault();
    if (!recipeProductId) {
      setMsgError(true);
      setMsg("Ürün seç");
      return;
    }
    const lines = draftLines
      .filter((l) => l.materialId && Number(l.qty) > 0)
      .map((l) => ({
        materialId: l.materialId,
        qty: Number(l.qty),
      }));
    if (lines.length === 0) {
      setMsgError(true);
      setMsg("En az bir hammadde + miktar gir");
      return;
    }
    const seen = new Set<string>();
    for (const l of lines) {
      if (seen.has(l.materialId)) {
        setMsgError(true);
        setMsg("Aynı hammadde birden fazla satırda olamaz — miktarı birleştir");
        return;
      }
      seen.add(l.materialId);
    }

    setBusy(true);
    const res = await fetch("/api/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "recipe",
        productId: recipeProductId,
        wastePercent: Number(wastePercent || 0),
        lines,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg("Reçete kaydedilemedi");
      return;
    }
    setMsgError(false);
    setMsg(`Reçete kaydedildi (${lines.length} hammadde)`);
    await load();
  }

  function startEdit(p: Product) {
    setEditingId(p._id);
    setEditDraft({
      name: p.name,
      category: p.category || "BAKLAVA",
      unit: p.unit || "büyük tepsi",
      defaultSalePrice: String(p.defaultSalePrice ?? 0),
      vatRate: p.vatRate ?? 0.13,
    });
  }

  function cancelEdit() {
    setEditingId(null);
  }

  async function saveEdit(id: string) {
    if (!editDraft.name.trim()) {
      setMsgError(true);
      setMsg("Ürün adı zorunlu");
      return;
    }
    const price = Number(editDraft.defaultSalePrice);
    if (Number.isNaN(price) || price < 0) {
      setMsgError(true);
      setMsg("Geçerli net fiyat gir");
      return;
    }
    setBusyId(id);
    const res = await fetch(`/api/products/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editDraft.name.trim(),
        category: editDraft.category,
        unit: editDraft.unit,
        defaultSalePrice: price,
        vatRate: editDraft.vatRate,
      }),
    });
    setBusyId(null);
    if (!res.ok) {
      setMsgError(true);
      setMsg("Ürün güncellenemedi");
      return;
    }
    setEditingId(null);
    setMsgError(false);
    setMsg("Ürün güncellendi");
    load();
  }

  async function removeProduct(p: Product) {
    if (!window.confirm(`${p.name} silinsin mi?`)) return;
    setBusyId(p._id);
    const res = await fetch(`/api/products/${p._id}`, { method: "DELETE" });
    setBusyId(null);
    if (!res.ok) {
      setMsgError(true);
      setMsg("Silinemedi");
      return;
    }
    if (editingId === p._id) setEditingId(null);
    if (recipeProductId === p._id) {
      setRecipeProductId("");
      setDraftLines([emptyLine()]);
    }
    setMsgError(false);
    setMsg("Ürün silindi");
    load();
  }

  const matName = (id: string) =>
    materials.find((m) => m._id === id)?.name ?? id;

  const matUnit = (id: string) =>
    materials.find((m) => m._id === id)?.unit ?? "";

  const usedMaterialIds = useMemo(
    () => new Set(draftLines.map((l) => l.materialId).filter(Boolean)),
    [draftLines]
  );

  const productsSorted = useMemo(
    () =>
      [...products].sort((a, b) => {
        const c = (a.category || "").localeCompare(b.category || "", "tr");
        if (c !== 0) return c;
        return a.name.localeCompare(b.name, "tr");
      }),
    [products]
  );

  useRegisterShare(
    productsSorted.length
      ? {
          title: "Smyrni — Ürün listesi",
          text: [
            "*Smyrni — Ürün listesi (fiyatlar)*",
            `Tarih: ${new Date().toLocaleDateString("tr-TR")}`,
            "",
            ...productsSorted.map((p) => {
              const vat = p.vatRate ?? 0.13;
              return `${p.category} · ${p.name} (${p.unit}) · net ${formatEur(p.defaultSalePrice)} · brüt ${formatEur(grossFromNet(p.defaultSalePrice, vat))}`;
            }),
          ].join("\n"),
        }
      : null
  );

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Ürün / reçete"
          description="1 tepsi (veya birim) için BOM. Birden fazla hammadde ekleyebilirsin. Maliyet = qty × son alım fiyatı."
          actions={
            <button
              type="button"
              className={btnGhost}
              onClick={() => window.print()}
              disabled={products.length === 0}
            >
              Yazdır / PDF
            </button>
          }
        />
      </div>

      <div className="mb-4 hidden print:block">
        <h1 className="text-xl font-semibold">Smyrni — Ürün listesi (fiyatlar)</h1>
        <p className="mt-1 text-sm">
          {new Date().toLocaleDateString("tr-TR")} · fiyatlar KDV hariç / dahil
        </p>
      </div>

      {msg ? (
        <p
          className={`mb-3 text-sm print:hidden ${msgError ? "text-red-700" : "text-(--accent)"}`}
        >
          {msg}
        </p>
      ) : null}

      <div className="grid gap-4 print:hidden lg:grid-cols-2">
        <Panel>
          <h3 className="mb-3 font-medium">Yeni ürün</h3>
          <form onSubmit={addProduct} className="space-y-3">
            <Field label="Ad">
              <input
                className={inputClass}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </Field>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Field label="Kategori">
                <select
                  className={inputClass}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {PRODUCT_CATEGORY_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Birim">
                <select
                  className={inputClass}
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                >
                  {PRODUCT_UNIT_OPTIONS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Satış fiyatı (KDV hariç)">
                <input
                  className={inputClass}
                  type="number"
                  step="any"
                  value={defaultSalePrice}
                  onChange={(e) => setDefaultSalePrice(e.target.value)}
                />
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
            </div>
            {Number(defaultSalePrice) > 0 ? (
              <p className="text-sm text-(--muted)">
                Brüt (KDV dahil):{" "}
                <span className="font-medium text-(--fg)">
                  {formatEur(grossFromNet(Number(defaultSalePrice), vatRate))}
                </span>
              </p>
            ) : null}
            <button className={btnPrimary} type="submit">
              Ürün ekle
            </button>
          </form>
        </Panel>

        <Panel>
          <h3 className="mb-3 font-medium">Reçete (çoklu hammadde)</h3>
          <form onSubmit={saveRecipe} className="space-y-3">
            <Field label="Ürün">
              <select
                className={inputClass}
                value={recipeProductId}
                onChange={(e) => selectRecipeProduct(e.target.value)}
                required
              >
                <option value="">Seç</option>
                {products.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Fire %">
              <input
                className={inputClass}
                type="number"
                step="any"
                value={wastePercent}
                onChange={(e) => setWastePercent(e.target.value)}
              />
            </Field>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Hammaddeler</span>
                <button
                  type="button"
                  className={btnGhost}
                  onClick={() =>
                    setDraftLines((rows) => [...rows, emptyLine()])
                  }
                >
                  + Hammadde ekle
                </button>
              </div>

              {draftLines.map((line, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-[1fr_7rem_auto] gap-2 items-end"
                >
                  <Field label={idx === 0 ? "Hammadde" : " "}>
                    <select
                      className={inputClass}
                      value={line.materialId}
                      onChange={(e) => {
                        const v = e.target.value;
                        setDraftLines((rows) =>
                          rows.map((r, i) =>
                            i === idx ? { ...r, materialId: v } : r
                          )
                        );
                      }}
                      required={idx === 0}
                    >
                      <option value="">Seç</option>
                      {materials.map((m) => {
                        const taken =
                          usedMaterialIds.has(m._id) &&
                          m._id !== line.materialId;
                        return (
                          <option key={m._id} value={m._id} disabled={taken}>
                            {m.name} ({m.unit})
                          </option>
                        );
                      })}
                    </select>
                  </Field>
                  <Field
                    label={
                      idx === 0
                        ? `Miktar${line.materialId ? ` (${matUnit(line.materialId)})` : ""}`
                        : " "
                    }
                  >
                    <input
                      className={inputClass}
                      type="number"
                      step="any"
                      min="0"
                      value={line.qty || ""}
                      onChange={(e) => {
                        const v = e.target.value;
                        setDraftLines((rows) =>
                          rows.map((r, i) =>
                            i === idx
                              ? { ...r, qty: v === "" ? 0 : Number(v) }
                              : r
                          )
                        );
                      }}
                      required={Boolean(line.materialId)}
                    />
                  </Field>
                  <button
                    type="button"
                    className={`${btnGhost} mb-0.5`}
                    disabled={draftLines.length <= 1}
                    onClick={() =>
                      setDraftLines((rows) =>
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
            </div>

            <button className={btnPrimary} type="submit" disabled={busy}>
              {busy ? "Kaydediliyor…" : "Reçeteyi kaydet"}
            </button>
          </form>
        </Panel>
      </div>

      <Panel className="mt-4 overflow-x-auto print:mt-0 print:border print:p-2">
        <table className="w-full text-left text-sm">
          <thead className="text-(--muted)">
            <tr>
              <th className="pb-2">Kategori</th>
              <th className="pb-2">Ürün</th>
              <th className="pb-2">Birim</th>
              <th className="pb-2">Net</th>
              <th className="pb-2">KDV</th>
              <th className="pb-2">Brüt</th>
              <th className="pb-2 print:hidden">Reçete</th>
              <th className="pb-2 w-28 print:hidden" />
            </tr>
          </thead>
          <tbody>
            {productsSorted.map((p) => {
              const recipe = recipes.find(
                (r) => r.productId === String(p._id)
              );
              const isEditing = editingId === p._id;
              const vat = isEditing
                ? editDraft.vatRate
                : (p.vatRate ?? 0.13);
              const net = isEditing
                ? Number(editDraft.defaultSalePrice || 0)
                : p.defaultSalePrice;
              return (
                <tr key={p._id} className="border-t border-(--line)">
                  <td className="py-2 align-middle">
                    {isEditing ? (
                      <select
                        className={inputClass}
                        value={editDraft.category}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            category: e.target.value,
                          }))
                        }
                      >
                        {PRODUCT_CATEGORY_OPTIONS.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    ) : (
                      p.category
                    )}
                  </td>
                  <td className="py-2 align-middle font-medium">
                    {isEditing ? (
                      <input
                        className={`${inputClass} min-w-28`}
                        value={editDraft.name}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            name: e.target.value,
                          }))
                        }
                      />
                    ) : (
                      p.name
                    )}
                  </td>
                  <td className="py-2 align-middle">
                    {isEditing ? (
                      <select
                        className={inputClass}
                        value={editDraft.unit}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            unit: e.target.value,
                          }))
                        }
                      >
                        {(PRODUCT_UNIT_OPTIONS as readonly string[]).includes(
                          editDraft.unit
                        )
                          ? null
                          : (
                              <option value={editDraft.unit}>
                                {editDraft.unit}
                              </option>
                            )}
                        {PRODUCT_UNIT_OPTIONS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    ) : (
                      p.unit
                    )}
                  </td>
                  <td className="py-2 align-middle">
                    {isEditing ? (
                      <input
                        className={`${inputClass} min-w-20`}
                        type="number"
                        step="any"
                        min="0"
                        value={editDraft.defaultSalePrice}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            defaultSalePrice: e.target.value,
                          }))
                        }
                      />
                    ) : (
                      formatEur(p.defaultSalePrice)
                    )}
                  </td>
                  <td className="py-2 align-middle">
                    {isEditing ? (
                      <select
                        className={inputClass}
                        value={editDraft.vatRate}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            vatRate: Number(e.target.value),
                          }))
                        }
                      >
                        <option value={0.13}>%13</option>
                        <option value={0.24}>%24</option>
                        <option value={0}>%0</option>
                      </select>
                    ) : (
                      `%${Math.round(vat * 100)}`
                    )}
                  </td>
                  <td className="py-2 align-middle">
                    {formatEur(grossFromNet(net, vat))}
                  </td>
                  <td className="py-2 text-(--muted) print:hidden">
                    {recipe?.lines?.length
                      ? recipe.lines
                          .map(
                            (l) =>
                              `${matName(l.materialId)} ${l.qty}${
                                matUnit(l.materialId)
                                  ? ` ${matUnit(l.materialId)}`
                                  : ""
                              }`
                          )
                          .join(" · ")
                      : "—"}
                  </td>
                  <td className="py-2 align-middle print:hidden">
                    {isEditing ? (
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          className={`${btnPrimary} px-2 py-1 text-xs`}
                          disabled={busyId === p._id}
                          onClick={() => saveEdit(p._id)}
                        >
                          Kaydet
                        </button>
                        <button
                          type="button"
                          className={`${btnGhost} px-2 py-1 text-xs`}
                          disabled={busyId === p._id}
                          onClick={cancelEdit}
                        >
                          İptal
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          className={`${btnGhost} px-2 py-1 text-xs`}
                          disabled={busyId === p._id}
                          onClick={() => startEdit(p)}
                        >
                          Düzenle
                        </button>
                        <button
                          type="button"
                          className={`${btnGhost} px-2 py-1 text-xs text-red-700`}
                          disabled={busyId === p._id}
                          onClick={() => removeProduct(p)}
                        >
                          Sil
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {productsSorted.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-6 text-(--muted)">
                  Henüz ürün yok.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
