import type { MydataInvoice, MydataInvoiceLine } from "./types";

const TRANSMITTED_BASE =
  "https://mydatapi.aade.gr/myDATA/RequestTransmittedDocs";
const RECEIVED_BASE = "https://mydatapi.aade.gr/myDATA/RequestDocs";

function credentials() {
  const user = process.env.MYDATA_USER?.trim();
  const key = process.env.MYDATA_SUBSCRIPTION_KEY?.trim();
  if (!user || !key) {
    throw new Error("MYDATA_USER / MYDATA_SUBSCRIPTION_KEY tanımlı değil");
  }
  return { user, key };
}

function athensDate(d = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Athens",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

function daysAgo(n: number) {
  return athensDate(new Date(Date.now() - n * 86400000));
}

function unwrapPayload(raw: string): string {
  let text = raw.trim();
  const m = text.match(/<string[^>]*>([\s\S]*)<\/string>/i);
  if (m) text = m[1];
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function pick(block: string, tag: string) {
  const m = block.match(new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, "i"));
  return m?.[1]?.trim() ?? "";
}

/** myDATA vatCategory → oran */
function vatRateFromCategory(cat: string): number {
  switch (cat.trim()) {
    case "1":
      return 0.24;
    case "2":
      return 0.13;
    case "3":
      return 0.06;
    case "4":
      return 0.17;
    case "5":
      return 0.09;
    case "6":
      return 0.04;
    case "7":
      return 0;
    case "8":
      return 0.03;
    default:
      return 0.13;
  }
}

function parseInvoices(xml: string): MydataInvoice[] {
  return [...xml.matchAll(/<invoice\b[\s\S]*?<\/invoice>/gi)].map((m) => {
    const block = m[0];
    const issuer = block.match(/<issuer\b[\s\S]*?<\/issuer>/i)?.[0] ?? "";
    const counterpart =
      block.match(/<counterpart\b[\s\S]*?<\/counterpart>/i)?.[0] ?? "";
    const summary =
      block.match(/<invoiceSummary\b[\s\S]*?<\/invoiceSummary>/i)?.[0] ?? "";
    const header =
      block.match(/<invoiceHeader\b[\s\S]*?<\/invoiceHeader>/i)?.[0] ?? "";

    const lines: MydataInvoiceLine[] = [
      ...block.matchAll(/<invoiceDetails\b[\s\S]*?<\/invoiceDetails>/gi),
    ].map((lm) => {
      const b = lm[0];
      const qty = Number(pick(b, "quantity")) || 0;
      const netValue = Number(pick(b, "netValue")) || 0;
      return {
        lineNumber: Number(pick(b, "lineNumber")) || 0,
        code: pick(b, "itemCode"),
        description: pick(b, "itemDescr"),
        qty,
        measurementUnit: pick(b, "measurementUnit"),
        netValue,
        unitPrice: qty > 0 ? netValue / qty : 0,
        vatRate: vatRateFromCategory(pick(b, "vatCategory")),
        vatAmount: Number(pick(b, "vatAmount")) || 0,
      };
    });

    return {
      mark: pick(block, "mark"),
      uid: pick(block, "uid"),
      issueDate: pick(header, "issueDate"),
      series: pick(header, "series"),
      aa: pick(header, "aa"),
      invoiceType: pick(header, "invoiceType"),
      issuerVat: pick(issuer, "vatNumber"),
      issuerName: pick(issuer, "name"),
      counterpartVat: pick(counterpart, "vatNumber"),
      counterpartName: pick(counterpart, "name"),
      totalNet: Number(pick(summary, "totalNetValue")) || 0,
      totalVat: Number(pick(summary, "totalVatAmount")) || 0,
      totalGross: Number(pick(summary, "totalGrossValue")) || 0,
      lines,
    };
  });
}

function continuation(xml: string) {
  const pk = xml.match(/<nextPartitionKey>([^<]*)<\/nextPartitionKey>/i)?.[1];
  const rk = xml.match(/<nextRowKey>([^<]*)<\/nextRowKey>/i)?.[1];
  return pk && rk ? { nextPartitionKey: pk, nextRowKey: rk } : null;
}

async function fetchPage(
  base: string,
  user: string,
  key: string,
  params: Record<string, string>
) {
  const url = new URL(base);
  for (const [k, v] of Object.entries(params)) {
    if (v) url.searchParams.set(k, v);
  }
  const res = await fetch(url, {
    headers: {
      "aade-user-id": user,
      "ocp-apim-subscription-key": key,
      Accept: "application/xml",
    },
    cache: "no-store",
  });
  const raw = await res.text();
  if (!res.ok) {
    throw new Error(`myDATA ${res.status}: ${raw.slice(0, 300)}`);
  }
  return unwrapPayload(raw);
}

async function pullRange(
  base: string,
  dateFrom: string,
  dateTo: string
): Promise<MydataInvoice[]> {
  const { user, key } = credentials();
  const all: MydataInvoice[] = [];
  let token: { nextPartitionKey: string; nextRowKey: string } | null = null;
  let pages = 0;

  do {
    pages++;
    const params: Record<string, string> = {
      mark: "0",
      dateFrom,
      dateTo,
    };
    if (token) {
      params.nextPartitionKey = token.nextPartitionKey;
      params.nextRowKey = token.nextRowKey;
    }
    const xml = await fetchPage(base, user, key, params);
    all.push(...parseInvoices(xml));
    token = continuation(xml);
  } while (token && pages < 50);

  all.sort((a, b) => Number(b.mark) - Number(a.mark));
  return all;
}

/** yyyy-MM-dd → dd/MM/yyyy */
export function toAadeDate(isoDay: string): string {
  const m = isoDay.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw new Error("Tarih yyyy-MM-dd olmalı");
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function athensTodayIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Athens",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function markBelow(target: string) {
  let below = "0";
  try {
    const n = BigInt(target);
    if (n > BigInt(0)) below = String(n - BigInt(1));
  } catch {
    below = "0";
  }
  return below;
}

async function fetchByMark(
  base: string,
  mark: string,
  issueDateIso: string | undefined,
  byIso: (from: string, to?: string) => Promise<MydataInvoice[]>,
  pullLastDays: (from: string, to: string) => Promise<MydataInvoice[]>
): Promise<MydataInvoice | null> {
  const target = String(mark).trim();
  if (!target) return null;

  if (issueDateIso) {
    const list = await byIso(issueDateIso);
    return list.find((i) => i.mark === target) ?? null;
  }

  const { user, key } = credentials();
  const xml = await fetchPage(base, user, key, {
    mark: markBelow(target),
    maxMark: target,
  });
  const list = parseInvoices(xml).filter((i) => i.mark === target);
  if (list[0]) return list[0];

  const today = athensDate();
  const list2 = await pullLastDays(daysAgo(14), today);
  return list2.find((i) => i.mark === target) ?? null;
}

/** dateFrom/dateTo: dd/MM/yyyy */
export async function pullTransmittedRange(dateFrom: string, dateTo: string) {
  return pullRange(TRANSMITTED_BASE, dateFrom, dateTo);
}

export async function pullReceivedRange(dateFrom: string, dateTo: string) {
  return pullRange(RECEIVED_BASE, dateFrom, dateTo);
}

export async function fetchTransmittedByIsoDate(
  dateFromIso: string,
  dateToIso?: string
) {
  return pullTransmittedRange(
    toAadeDate(dateFromIso),
    toAadeDate(dateToIso || dateFromIso)
  );
}

export async function fetchReceivedByIsoDate(
  dateFromIso: string,
  dateToIso?: string
) {
  return pullReceivedRange(
    toAadeDate(dateFromIso),
    toAadeDate(dateToIso || dateFromIso)
  );
}

export async function fetchTransmittedByMark(
  mark: string,
  issueDateIso?: string
) {
  return fetchByMark(
    TRANSMITTED_BASE,
    mark,
    issueDateIso,
    fetchTransmittedByIsoDate,
    pullTransmittedRange
  );
}

export async function fetchReceivedByMark(mark: string, issueDateIso?: string) {
  return fetchByMark(
    RECEIVED_BASE,
    mark,
    issueDateIso,
    fetchReceivedByIsoDate,
    pullReceivedRange
  );
}

export async function fetchLastTransmittedInvoice(lookbackDays = 3) {
  const today = athensDate();
  let list = await pullTransmittedRange(today, today);
  if (list.length === 0 && lookbackDays > 0) {
    list = await pullTransmittedRange(daysAgo(lookbackDays), today);
  }
  return list[0] ?? null;
}

export async function fetchLastReceivedInvoice(lookbackDays = 7) {
  const today = athensDate();
  let list = await pullReceivedRange(today, today);
  if (list.length === 0 && lookbackDays > 0) {
    list = await pullReceivedRange(daysAgo(lookbackDays), today);
  }
  return list[0] ?? null;
}
