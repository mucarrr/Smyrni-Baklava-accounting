"use client";

import {
  Field,
  Panel,
  btnGhost,
  btnPrimary,
  inputClass,
} from "@/components/ui/primitives";
import { formatDateTr, formatEur, upperTr } from "@/lib/utils";
import { SearchableSelect } from "@/components/ui/SearchableSelect";

type CiroRow = {
  _id: string;
  date: string;
  cashAmount: number;
  bankAmount: number;
};

export function BranchCiroPanel({
  branchOptions,
  partyId,
  month,
  date,
  cash,
  bank,
  note,
  busy,
  rows,
  onPartyId,
  onMonth,
  onDate,
  onCash,
  onBank,
  onNote,
  onSubmit,
  onRemove,
}: {
  branchOptions: { value: string; label: string; keywords: string }[];
  partyId: string;
  month: string;
  date: string;
  cash: string;
  bank: string;
  note: string;
  busy: boolean;
  rows: CiroRow[];
  onPartyId: (v: string) => void;
  onMonth: (v: string) => void;
  onDate: (v: string) => void;
  onCash: (v: string) => void;
  onBank: (v: string) => void;
  onNote: (v: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onRemove: (id: string) => void;
}) {
  const monthTotal = rows.reduce(
    (s, c) => s + (c.cashAmount ?? 0) + (c.bankAmount ?? 0),
    0,
  );

  return (
    <Panel className="mb-4 print:border print:p-2">
      <div className="mb-3 grid gap-3 md:grid-cols-3 print:hidden">
        <Field label="Şube">
          <SearchableSelect
            value={partyId}
            onChange={onPartyId}
            options={branchOptions}
            placeholder="Glyfada şube"
          />
        </Field>
        <Field label="Ay (rapor / liste)">
          <input
            className={inputClass}
            type="month"
            value={month}
            onChange={(e) => onMonth(e.target.value)}
          />
        </Field>
      </div>

      <div className="mb-2 flex items-center justify-between rounded-md bg-[#1d4e89] px-3 py-2 text-sm text-white">
        <h3 className="font-semibold tracking-wide">
          {upperTr("Günlük ciro")}
        </h3>
        <span className="font-semibold tabular-nums">
          {formatEur(monthTotal)}
        </span>
      </div>
      <form
        onSubmit={onSubmit}
        className="mb-4 grid gap-3 md:grid-cols-2 lg:grid-cols-5 print:hidden"
      >
        <Field label="Tarih">
          <input
            className={inputClass}
            type="date"
            value={date}
            onChange={(e) => onDate(e.target.value)}
            required
          />
        </Field>
        <Field label="Nakit">
          <input
            className={inputClass}
            type="number"
            step="any"
            min="0"
            value={cash}
            onChange={(e) => onCash(e.target.value)}
          />
        </Field>
        <Field label="Banka">
          <input
            className={inputClass}
            type="number"
            step="any"
            min="0"
            value={bank}
            onChange={(e) => onBank(e.target.value)}
          />
        </Field>
        <Field label="Not">
          <input
            className={inputClass}
            value={note}
            onChange={(e) => onNote(e.target.value)}
          />
        </Field>
        <div className="flex items-end">
          <button className={btnPrimary} type="submit" disabled={busy}>
            Kaydet
          </button>
        </div>
      </form>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-(--line) bg-[#e7f0f8] text-[#163a66]">
              <th className="px-2 py-1.5">Tarih</th>
              <th className="px-2 py-1.5">Nakit</th>
              <th className="px-2 py-1.5">Banka</th>
              <th className="px-2 py-1.5">Toplam</th>
              <th className="px-2 py-1.5 print:hidden" />
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c._id} className="border-b border-(--line)/60">
                <td className="px-2 py-2">{formatDateTr(c.date)}</td>
                <td className="px-2 py-2 tabular-nums text-[#1d4e89]">
                  {formatEur(c.cashAmount)}
                </td>
                <td className="px-2 py-2 tabular-nums text-[#1f6b4a]">
                  {formatEur(c.bankAmount)}
                </td>
                <td className="px-2 py-2 font-medium tabular-nums">
                  {formatEur((c.cashAmount ?? 0) + (c.bankAmount ?? 0))}
                </td>
                <td className="px-2 py-2 text-right print:hidden">
                  <button
                    type="button"
                    className={btnGhost}
                    onClick={() => onRemove(c._id)}
                  >
                    Sil
                  </button>
                </td>
              </tr>
            ))}
            {!rows.length ? (
              <tr>
                <td colSpan={5} className="px-2 py-3 text-(--muted)">
                  Bu ay ciro yok
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
