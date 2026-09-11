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

type Party = { _id: string; name: string; type: string; code?: string };
type Material = { _id: string; name: string; unit: string; vatRate: number };

export default function AlimlarPage() {
  const [suppliers, setSuppliers] = useState<Party[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [purchases, setPurchases] = useState<
    {
      _id: string;
      date: string;
      invoiceNo?: string;
      totalGross: number;
      paidAmount: number;
      partyId?: { name: string };
    }[]
  >([]);
  const [partyId, setPartyId] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [qty, setQty] = useState("");
  const [unitPriceNet, setUnitPriceNet] = useState("");
  const [vatRate, setVatRate] = useState(0.13);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [paidAmount, setPaidAmount] = useState("0");
  const [msg, setMsg] = useState("");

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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/purchases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        partyId,
        date: new Date().toISOString(),
        invoiceNo,
        paidAmount: Number(paidAmount || 0),
        lines: [
          {
            materialId,
            qty: Number(qty),
            unitPriceNet: Number(unitPriceNet),
            vatRate,
          },
        ],
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data.error ?? "Alım kaydedilemedi");
      return;
    }
    setMsg("Alım kaydedildi — stok + son alım güncellendi");
    setQty("");
    setUnitPriceNet("");
    setInvoiceNo("");
    setPaidAmount("0");
    load();
  }

  return (
    <div>
      <PageHeader
        title="Alımlar"
        description="Tedarikçi faturası → stok girişi + cari borç. Son alım fiyatı yazılır."
      />
      {msg ? <p className="mb-3 text-sm text-(--accent)">{msg}</p> : null}

      <Panel className="mb-4">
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
          <Field label="Fatura no">
            <input
              className={inputClass}
              value={invoiceNo}
              onChange={(e) => setInvoiceNo(e.target.value)}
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
                  {m.name} ({m.unit})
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
          <Field label="Ödenen (şimdi)">
            <input
              className={inputClass}
              type="number"
              step="any"
              value={paidAmount}
              onChange={(e) => setPaidAmount(e.target.value)}
            />
          </Field>
          <div className="flex items-end">
            <button className={btnPrimary} type="submit">
              Alımı kaydet
            </button>
          </div>
        </form>
      </Panel>

      <Panel className="overflow-x-auto">
        <table className="w-full min-w-140 text-left text-sm">
          <thead className="text-(--muted)">
            <tr>
              <th className="pb-2">Tarih</th>
              <th className="pb-2">Tedarikçi</th>
              <th className="pb-2">Fatura</th>
              <th className="pb-2">Brüt</th>
              <th className="pb-2">Ödenen</th>
              <th className="pb-2">Kalan</th>
            </tr>
          </thead>
          <tbody>
            {purchases.map((p) => (
              <tr key={p._id} className="border-t border-(--line)">
                <td className="py-2">
                  {new Date(p.date).toLocaleDateString("tr-TR")}
                </td>
                <td className="py-2">{p.partyId?.name ?? "—"}</td>
                <td className="py-2">{p.invoiceNo || "—"}</td>
                <td className="py-2">{formatEur(p.totalGross)}</td>
                <td className="py-2">{formatEur(p.paidAmount)}</td>
                <td className="py-2">
                  {formatEur(p.totalGross - p.paidAmount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
