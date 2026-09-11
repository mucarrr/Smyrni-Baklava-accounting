import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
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
  return unit ? `${n} ${unit}` : n;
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
