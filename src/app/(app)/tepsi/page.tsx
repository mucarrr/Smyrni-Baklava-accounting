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

type Party = { _id: string; name: string };
type Product = {
  _id: string;
  name: string;
  unit: string;
  defaultSalePrice: number;
};
type Sale = {
  _id: string;
  date: string;
  totalRevenue: number;
  totalCogs: number;
  partyId?: { name: string };
};

export default function TepsiPage() {
  const [stores, setStores] = useState<Party[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [partyId, setPartyId] = useState("");
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("");
  const [unitPrice, setUnitPrice] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [consumeStock, setConsumeStock] = useState(true);
  const [msg, setMsg] = useState("");

  async function load() {
    const [storesRes, productsRes, salesRes] = await Promise.all([
      fetch("/api/parties?type=store").then((r) => r.json()),
      fetch("/api/products").then((r) => r.json()),
      fetch("/api/sales").then((r) => r.json()),
    ]);
    setStores(storesRes);
    setProducts(productsRes.products ?? []);
    setSales(salesRes);
  }

  useEffect(() => {
    load();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/sales", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        partyId,
        date: new Date(date).toISOString(),
        consumeStock,
        lines: [
          {
            productId,
            qty: Number(qty),
            unitPrice: unitPrice ? Number(unitPrice) : undefined,
          },
        ],
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(typeof data.error === "string" ? data.error : "Kayıt başarısız");
      return;
    }
    setMsg(
      `Kaydedildi — ciro ${formatEur(data.totalRevenue)}, maliyet ${formatEur(data.totalCogs)}`
    );
    setQty("");
    setUnitPrice("");
    load();
  }

  return (
    <div>
      <PageHeader
        title="Günlük tepsi"
        description="Şube sevkiyatı. Reçete varsa stok düşer; COGS = son alım × BOM."
      />
      {msg ? <p className="mb-3 text-sm text-(--accent)">{msg}</p> : null}

      <Panel className="mb-4">
        <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
          <Field label="Tarih">
            <input
              className={inputClass}
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </Field>
          <Field label="Şube">
            <select
              className={inputClass}
              value={partyId}
              onChange={(e) => setPartyId(e.target.value)}
              required
            >
              <option value="">Seç</option>
              {stores.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Ürün">
            <select
              className={inputClass}
              value={productId}
              onChange={(e) => {
                setProductId(e.target.value);
                const p = products.find((x) => x._id === e.target.value);
                if (p?.defaultSalePrice)
                  setUnitPrice(String(p.defaultSalePrice));
              }}
              required
            >
              <option value="">Seç</option>
              {products.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name} ({p.unit})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tepsi / miktar">
            <input
              className={inputClass}
              type="number"
              step="any"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              required
            />
          </Field>
          <Field label="Birim satış fiyatı (EUR, opsiyonel)">
            <input
              className={inputClass}
              type="number"
              step="any"
              value={unitPrice}
              onChange={(e) => setUnitPrice(e.target.value)}
            />
          </Field>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <input
              type="checkbox"
              checked={consumeStock}
              onChange={(e) => setConsumeStock(e.target.checked)}
            />
            Reçeteden stok düş
          </label>
          <div className="md:col-span-2">
            <button className={btnPrimary} type="submit">
              Sevkiyatı kaydet
            </button>
          </div>
        </form>
      </Panel>

      <Panel className="overflow-x-auto">
        <table className="w-full min-w-140 text-left text-sm">
          <thead className="text-(--muted)">
            <tr>
              <th className="pb-2">Tarih</th>
              <th className="pb-2">Şube</th>
              <th className="pb-2">Ciro</th>
              <th className="pb-2">COGS</th>
              <th className="pb-2">Marj</th>
            </tr>
          </thead>
          <tbody>
            {sales.map((s) => (
              <tr key={s._id} className="border-t border-(--line)">
                <td className="py-2">
                  {new Date(s.date).toLocaleDateString("tr-TR")}
                </td>
                <td className="py-2">{s.partyId?.name ?? "—"}</td>
                <td className="py-2">{formatEur(s.totalRevenue)}</td>
                <td className="py-2">{formatEur(s.totalCogs)}</td>
                <td className="py-2">
                  {formatEur(s.totalRevenue - s.totalCogs)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
