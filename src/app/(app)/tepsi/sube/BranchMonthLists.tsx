"use client";

import { formatDateTr, formatEur } from "@/lib/utils";

export type TransferRow = {
  id: string;
  date: string;
  linesLabel: string;
  note: string;
  isInternalTransfer: boolean;
  total: number;
  paid: number;
  remaining: number;
};

export type PaymentRow = {
  id: string;
  date: string;
  amount: number;
  methodLabel: string;
  note: string;
};

export type ExpenseRow = {
  id: string;
  date: string;
  category: string;
  description: string;
  gross: number;
  paid: number;
  remaining: number;
  linked: boolean;
};

function Empty({ text }: { text: string }) {
  return (
    <tr>
      <td colSpan={8} className="px-2 py-3 text-(--muted)">
        {text}
      </td>
    </tr>
  );
}

export function TransferTable({ rows }: { rows: TransferRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-160 text-left text-sm">
        <thead>
          <tr className="border-b border-(--line) bg-[#fbf3df] text-[#5c3b08]">
            <th className="px-2 py-1.5">Tarih</th>
            <th className="px-2 py-1.5">Ürün</th>
            <th className="px-2 py-1.5">Tür</th>
            <th className="px-2 py-1.5 text-right">Tutar</th>
            <th className="px-2 py-1.5 text-right">Ödenen</th>
            <th className="px-2 py-1.5 text-right">Kalan</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-(--line)/60">
              <td className="px-2 py-2 whitespace-nowrap">
                {formatDateTr(r.date)}
              </td>
              <td className="px-2 py-2">{r.linesLabel}</td>
              <td className="px-2 py-2">
                {r.isInternalTransfer ? "İç transfer" : "Satış"}
              </td>
              <td className="px-2 py-2 text-right tabular-nums">
                {formatEur(r.total)}
              </td>
              <td className="px-2 py-2 text-right tabular-nums">
                {formatEur(r.paid)}
              </td>
              <td className="px-2 py-2 text-right tabular-nums">
                {formatEur(r.remaining)}
              </td>
            </tr>
          ))}
          {!rows.length ? <Empty text="Bu ay sevkiyat yok" /> : null}
        </tbody>
      </table>
    </div>
  );
}

export function PaymentTable({ rows }: { rows: PaymentRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-120 text-left text-sm">
        <thead>
          <tr className="border-b border-(--line) bg-[#e7f3ec] text-[#143d2b]">
            <th className="px-2 py-1.5">Tarih</th>
            <th className="px-2 py-1.5">Yöntem</th>
            <th className="px-2 py-1.5">Not</th>
            <th className="px-2 py-1.5 text-right">Tutar</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-(--line)/60">
              <td className="px-2 py-2 whitespace-nowrap">
                {formatDateTr(r.date)}
              </td>
              <td className="px-2 py-2">{r.methodLabel}</td>
              <td className="px-2 py-2">{r.note || "—"}</td>
              <td className="px-2 py-2 text-right tabular-nums text-[#1f6b4a]">
                {formatEur(r.amount)}
              </td>
            </tr>
          ))}
          {!rows.length ? (
            <tr>
              <td colSpan={4} className="px-2 py-3 text-(--muted)">
                Bu ay tahsilat yok
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

export function ExpenseTable({ rows }: { rows: ExpenseRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-160 text-left text-sm">
        <thead>
          <tr className="border-b border-(--line) bg-[#f7eef2] text-[#6b3a4e]">
            <th className="px-2 py-1.5">Tarih</th>
            <th className="px-2 py-1.5">Gider</th>
            <th className="px-2 py-1.5 text-right">Tutar</th>
            <th className="px-2 py-1.5 text-right">Ödenen</th>
            <th className="px-2 py-1.5 text-right">Kalan</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-(--line)/60">
              <td className="px-2 py-2 whitespace-nowrap">
                {formatDateTr(r.date)}
              </td>
              <td className="px-2 py-2">
                {r.category}
                {r.description ? ` · ${r.description}` : ""}
                {!r.linked ? (
                  <span className="ml-1 text-xs text-(--muted)">
                    (şubeye bağlanmamış)
                  </span>
                ) : null}
              </td>
              <td className="px-2 py-2 text-right tabular-nums">
                {formatEur(r.gross)}
              </td>
              <td className="px-2 py-2 text-right tabular-nums">
                {formatEur(r.paid)}
              </td>
              <td className="px-2 py-2 text-right tabular-nums">
                {formatEur(r.remaining)}
              </td>
            </tr>
          ))}
          {!rows.length ? (
            <tr>
              <td colSpan={5} className="px-2 py-3 text-(--muted)">
                Bu ay gider yok
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
