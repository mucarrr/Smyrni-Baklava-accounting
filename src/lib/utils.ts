import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function upperTr(value: string): string {
  return value.toLocaleUpperCase("tr-TR");
}

export function formatEur(value: number): string {
  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: "EUR",
  }).format(value);
}

export function formatQty(value: number, unit?: string): string {
  const n = new Intl.NumberFormat("tr-TR", {
    maximumFractionDigits: 3,
  }).format(value);
  return unit ? `${n} ${upperTr(unit)}` : n;
}

export function formatDateTr(value: string | Date): string {
  return new Date(value).toLocaleDateString("tr-TR");
}

/** date input (yyyy-mm-dd) → yerel gün, timezone kayması olmasın */
export function dateInputToIso(dateStr: string): string {
  return `${dateStr}T12:00:00.000Z`;
}

export function todayInputValue(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Date/ISO → date input değeri (yyyy-mm-dd) */
export function toDateInputValue(value?: string | Date | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** month input değeri: yyyy-MM */
export function currentMonthInput(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

/** yyyy-MM → o ayın ortası (aylık istatistik için) */
export function monthInputToIso(ym: string): string {
  return `${ym}-15T12:00:00.000Z`;
}
