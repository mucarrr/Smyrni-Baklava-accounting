"use client";

import { useEffect, useState } from "react";
import {
  PageHeader,
  Panel,
  Field,
  inputClass,
  btnPrimary,
} from "@/components/ui/primitives";
import { formatEur } from "@/lib/utils";

type Material = { _id: string; name: string; unit: string };
type Product = {
  _id: string;
  name: string;
  category: string;
  unit: string;
  defaultSalePrice: number;
};
type Recipe = {
  _id: string;
  productId: string;
  wastePercent?: number;
  lines: { materialId: string; qty: number }[];
};

export default function UrunlerPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("baklava");
  const [unit, setUnit] = useState("tepsi");
  const [defaultSalePrice, setDefaultSalePrice] = useState("");
  const [recipeProductId, setRecipeProductId] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [recipeQty, setRecipeQty] = useState("");
  const [wastePercent, setWastePercent] = useState("0");
  const [msg, setMsg] = useState("");

  async function load() {
    const [p, m] = await Promise.all([
      fetch("/api/products").then((r) => r.json()),
      fetch("/api/materials").then((r) => r.json()),
    ]);
    setProducts(p.products ?? []);
    setRecipes(p.recipes ?? []);
    setMaterials(m);
  }

  useEffect(() => {
    load();
  }, []);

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
      }),
    });
    if (!res.ok) {
      setMsg("Ürün eklenemedi");
      return;
    }
    setName("");
    setDefaultSalePrice("");
    setMsg("Ürün eklendi");
    load();
  }

  async function saveRecipe(e: React.FormEvent) {
    e.preventDefault();
    const existing = recipes.find((r) => String(r.productId) === recipeProductId);
    const lines = existing ? [...existing.lines] : [];
    lines.push({ materialId, qty: Number(recipeQty) });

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
    if (!res.ok) {
      setMsg("Reçete kaydedilemedi");
      return;
    }
    setRecipeQty("");
    setMsg("Reçete satırı eklendi");
    load();
  }

  const matName = (id: string) =>
    materials.find((m) => m._id === id)?.name ?? id;

  return (
    <div>
      <PageHeader
        title="Ürün / reçete"
        description="1 tepsi (veya birim) için BOM. Maliyet = qty × son alım fiyatı."
      />
      {msg ? <p className="mb-3 text-sm text-(--accent)">{msg}</p> : null}

      <div className="grid gap-4 lg:grid-cols-2">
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
            <div className="grid grid-cols-3 gap-2">
              <Field label="Kategori">
                <select
                  className={inputClass}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {["baklava", "lokum", "diger"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <Field label="Birim">
                <select
                  className={inputClass}
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                >
                  {["tepsi", "kg", "adet"].map((u) => (
                    <option key={u}>{u}</option>
                  ))}
                </select>
              </Field>
              <Field label="Satış fiyatı">
                <input
                  className={inputClass}
                  type="number"
                  step="any"
                  value={defaultSalePrice}
                  onChange={(e) => setDefaultSalePrice(e.target.value)}
                />
              </Field>
            </div>
            <button className={btnPrimary} type="submit">
              Ürün ekle
            </button>
          </form>
        </Panel>

        <Panel>
          <h3 className="mb-3 font-medium">Reçete satırı ekle</h3>
          <form onSubmit={saveRecipe} className="space-y-3">
            <Field label="Ürün">
              <select
                className={inputClass}
                value={recipeProductId}
                onChange={(e) => setRecipeProductId(e.target.value)}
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
            <Field label="Hammadde">
              <select
                className={inputClass}
                value={materialId}
                onChange={(e) => setMaterialId(e.target.value)}
                required
              >
                <option value="">Seç</option>
                {materials.map((m) => (
                  <option key={m._id} value={m._id}>
                    {m.name} ({m.unit})
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Miktar / 1 birim">
                <input
                  className={inputClass}
                  type="number"
                  step="any"
                  value={recipeQty}
                  onChange={(e) => setRecipeQty(e.target.value)}
                  required
                />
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
            </div>
            <button className={btnPrimary} type="submit">
              Satır ekle
            </button>
          </form>
        </Panel>
      </div>

      <Panel className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-(--muted)">
            <tr>
              <th className="pb-2">Ürün</th>
              <th className="pb-2">Fiyat</th>
              <th className="pb-2">Reçete</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => {
              const recipe = recipes.find(
                (r) => String(r.productId) === String(p._id)
              );
              return (
                <tr key={p._id} className="border-t border-(--line)">
                  <td className="py-2">
                    {p.name}{" "}
                    <span className="text-(--muted)">({p.unit})</span>
                  </td>
                  <td className="py-2">{formatEur(p.defaultSalePrice)}</td>
                  <td className="py-2 text-(--muted)">
                    {recipe?.lines?.length
                      ? recipe.lines
                          .map((l) => `${matName(String(l.materialId))} ${l.qty}`)
                          .join(" · ")
                      : "—"}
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
