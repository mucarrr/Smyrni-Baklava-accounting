"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import {
  PageHeader,
  Panel,
  btnGhost,
} from "@/components/ui/primitives";
import { formatEur, upperTr } from "@/lib/utils";
import { useRegisterShare } from "@/components/share/ShareContext";
import { readJsonBody } from "@/lib/http";

type CostLine = {
  materialId: string;
  materialName: string;
  materialUnit: string;
  qty: number;
  lastPurchasePrice: number;
  lineCost: number;
};

type CostRow = {
  productId: string;
  name: string;
  category: string;
  unit: string;
  salePriceNet: number;
  vatRate: number;
  wastePercent: number;
  hasRecipe: boolean;
  lines: CostLine[];
  unitCost: number;
  margin: number;
  marginPercent: number | null;
};

export default function UrunMaliyetPage() {
  const [items, setItems] = useState<CostRow[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [msg, setMsg] = useState("");

  async function load() {
    const res = await fetch("/api/products/costs");
    if (!res.ok) {
      setMsg("Maliyetler yüklenemedi");
      return;
    }
    const data = await readJsonBody<{ items?: CostRow[] }>(res);
    setItems(data?.items ?? []);
    setMsg("");
  }

  useEffect(() => {
    load();
  }, []);

  const itemsSorted = useMemo(
    () =>
      [...items].sort((a, b) => {
        const c = (a.category || "").localeCompare(b.category || "", "tr");
        if (c !== 0) return c;
        return a.name.localeCompare(b.name, "tr");
      }),
    [items]
  );

  const totals = useMemo(() => {
    const withRecipe = items.filter((i) => i.hasRecipe);
    return {
      count: withRecipe.length,
      avgCost:
        withRecipe.length > 0
          ? withRecipe.reduce((s, i) => s + i.unitCost, 0) / withRecipe.length
          : 0,
    };
  }, [items]);

  useRegisterShare(
    itemsSorted.length
      ? {
          title: "Smyrni — Ürün maliyeti",
          text: [
            "*Smyrni — Ürün maliyeti*",
            `Tarih: ${new Date().toLocaleDateString("tr-TR")}`,
            `Reçeteli: ${totals.count} · ort. maliyet ${formatEur(totals.avgCost)}`,
            "",
            ...itemsSorted
              .filter((r) => r.hasRecipe)
              .map(
                (r) =>
                  `${r.name}: maliyet ${formatEur(r.unitCost)} · satış ${formatEur(r.salePriceNet)} · marj ${formatEur(r.margin)}`
              ),
          ].join("\n"),
        }
      : null
  );

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Ürün maliyeti"
          description="Reçete × son alım fiyatı (fire dahil). Satış fiyatı KDV hariç."
          actions={
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnGhost} onClick={() => load()}>
                Yenile
              </button>
              <button
                type="button"
                className={btnGhost}
                onClick={() => window.print()}
                disabled={items.length === 0}
              >
                Yazdır / PDF
              </button>
            </div>
          }
        />
      </div>

      <div className="mb-4 hidden print:block">
        <div className="border-b-2 border-[#9a6412] pb-2">
          <p className="text-[10px] font-medium tracking-[0.14em] text-[#9a6412]">
            SMYRNI
          </p>
          <h1 className="text-lg leading-tight font-semibold">Ürün maliyeti</h1>
          <p className="text-xs text-[#5a6a60]">
            {new Date().toLocaleDateString("tr-TR")} · reçete × son alım (fire
            dahil)
          </p>
        </div>
      </div>

      {msg ? (
        <p className="mb-3 text-sm text-red-700 print:hidden">{msg}</p>
      ) : null}

      <Panel className="mb-4 text-sm text-(--muted) print:border print:p-2">
        Reçeteli ürün: {totals.count}
        {totals.count > 0 ? (
          <>
            {" "}
            · Ort. birim maliyet:{" "}
            <span className="font-medium text-(--ink)">
              {formatEur(totals.avgCost)}
            </span>
          </>
        ) : null}
      </Panel>

      <Panel className="overflow-x-auto print:border print:p-2">
        <table className="w-full min-w-180 text-left text-sm">
          <thead className="tone-gold">
            <tr>
              <th className="pb-2">Kategori</th>
              <th className="pb-2">Ürün</th>
              <th className="pb-2">Birim maliyet</th>
              <th className="pb-2">Satış net</th>
              <th className="pb-2">Marj</th>
              <th className="pb-2">Marj %</th>
              <th className="pb-2">Fire</th>
              <th className="pb-2 print:hidden" />
            </tr>
          </thead>
          <tbody>
            {itemsSorted.map((row) => {
              const open = openId === row.productId;
              return (
                <Fragment key={row.productId}>
                  <tr className="border-t border-(--line)">
                    <td className="py-2">{row.category}</td>
                    <td className="py-2">
                      <span className="font-medium">{row.name}</span>
                      <span className="ml-1.5 text-(--muted)">
                        ({upperTr(row.unit)})
                      </span>
                      {!row.hasRecipe ? (
                        <span className="ml-2 text-xs text-amber-700 print:hidden">
                          reçete yok
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2 font-medium">
                      {row.hasRecipe ? formatEur(row.unitCost) : "—"}
                    </td>
                    <td className="py-2">{formatEur(row.salePriceNet)}</td>
                    <td
                      className={`py-2 ${
                        row.hasRecipe && row.margin < 0 ? "text-red-700" : ""
                      }`}
                    >
                      {row.hasRecipe ? formatEur(row.margin) : "—"}
                    </td>
                    <td className="py-2">
                      {row.hasRecipe && row.marginPercent != null
                        ? `%${row.marginPercent}`
                        : "—"}
                    </td>
                    <td className="py-2">
                      {row.hasRecipe ? `%${row.wastePercent}` : "—"}
                    </td>
                    <td className="py-2 print:hidden">
                      {row.hasRecipe ? (
                        <button
                          type="button"
                          className={btnGhost}
                          onClick={() =>
                            setOpenId(open ? null : row.productId)
                          }
                        >
                          {open ? "Gizle" : "Detay"}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                  {row.hasRecipe ? (
                    <tr
                      className={`border-t border-(--line) bg-(--bg) ${
                        open ? "" : "hidden"
                      } print:table-row`}
                    >
                      <td colSpan={8} className="py-3">
                        <table className="w-full text-left text-sm">
                          <thead className="tone-green">
                            <tr>
                              <th className="pb-1 font-normal">Hammadde</th>
                              <th className="pb-1 font-normal">Miktar</th>
                              <th className="pb-1 font-normal">
                                Son alım (net)
                              </th>
                              <th className="pb-1 font-normal">
                                Satır maliyeti
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {row.lines.map((l) => (
                              <tr key={l.materialId}>
                                <td className="py-1">{l.materialName}</td>
                                <td className="py-1">
                                  {l.qty}
                                  {l.materialUnit
                                    ? ` ${upperTr(l.materialUnit)}`
                                    : ""}
                                </td>
                                <td className="py-1">
                                  {formatEur(l.lastPurchasePrice)}
                                  {l.lastPurchasePrice <= 0 ? (
                                    <span className="ml-1 text-xs text-amber-700">
                                      fiyat yok
                                    </span>
                                  ) : null}
                                </td>
                                <td className="py-1">
                                  {formatEur(l.lineCost)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
            {itemsSorted.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-6 text-(--muted)">
                  Ürün yok. Önce Ürün / reçete’den ürün ve reçete gir.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
