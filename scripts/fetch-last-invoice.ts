/**
 * myDATA'dan son iletilen faturayı çeker.
 * npx tsx --env-file=.env.local scripts/fetch-last-invoice.ts
 */
import { config } from "dotenv";
config({ path: ".env.local" });

const USER = process.env.MYDATA_USER?.trim();
const KEY = process.env.MYDATA_SUBSCRIPTION_KEY?.trim();
const BASE = "https://mydatapi.aade.gr/myDATA/RequestTransmittedDocs";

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
  // <string>...escaped xml...</string>
  const m = text.match(/<string[^>]*>([\s\S]*)<\/string>/i);
  if (m) text = m[1];
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

async function fetchPage(params: Record<string, string>) {
  const url = new URL(BASE);
  for (const [k, v] of Object.entries(params)) {
    if (v) url.searchParams.set(k, v);
  }
  const res = await fetch(url, {
    headers: {
      "aade-user-id": USER!,
      "ocp-apim-subscription-key": KEY!,
      Accept: "application/xml",
    },
  });
  const raw = await res.text();
  return { status: res.status, xml: unwrapPayload(raw), raw, url: url.toString() };
}

function pick(block: string, tag: string) {
  const m = block.match(new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, "i"));
  return m?.[1]?.trim() ?? "";
}

function extractInvoices(xml: string) {
  return [...xml.matchAll(/<invoice\b[\s\S]*?<\/invoice>/gi)].map((m) => {
    const block = m[0];
    const counterpart = block.match(/<counterpart\b[\s\S]*?<\/counterpart>/i)?.[0] ?? "";
    const summary = block.match(/<invoiceSummary\b[\s\S]*?<\/invoiceSummary>/i)?.[0] ?? "";
    const header = block.match(/<invoiceHeader\b[\s\S]*?<\/invoiceHeader>/i)?.[0] ?? "";
    const lines = [
      ...block.matchAll(/<invoiceDetails\b[\s\S]*?<\/invoiceDetails>/gi),
    ].map((lm) => {
      const b = lm[0];
      return {
        lineNumber: pick(b, "lineNumber"),
        code: pick(b, "itemCode"),
        description: pick(b, "itemDescr"),
        qty: pick(b, "quantity"),
        measurementUnit: pick(b, "measurementUnit"),
        netValue: pick(b, "netValue"),
        vatCategory: pick(b, "vatCategory"),
        vatAmount: pick(b, "vatAmount"),
        unitPrice: (() => {
          const q = Number(pick(b, "quantity"));
          const n = Number(pick(b, "netValue"));
          return q > 0 ? (n / q).toFixed(4) : "";
        })(),
      };
    });
    return {
      mark: pick(block, "mark"),
      uid: pick(block, "uid"),
      issueDate: pick(header, "issueDate"),
      series: pick(header, "series"),
      aa: pick(header, "aa"),
      invoiceType: pick(header, "invoiceType"),
      counterpartVat: pick(counterpart, "vatNumber"),
      counterpartName: pick(counterpart, "name"),
      totalNet: pick(summary, "totalNetValue"),
      totalVat: pick(summary, "totalVatAmount"),
      totalGross: pick(summary, "totalGrossValue"),
      lines,
    };
  });
}

function continuation(xml: string) {
  const pk = xml.match(/<nextPartitionKey>([^<]*)<\/nextPartitionKey>/i)?.[1];
  const rk = xml.match(/<nextRowKey>([^<]*)<\/nextRowKey>/i)?.[1];
  return pk && rk ? { nextPartitionKey: pk, nextRowKey: rk } : null;
}

async function pull(dateFrom: string, dateTo: string) {
  const all: ReturnType<typeof extractInvoices> = [];
  let token: { nextPartitionKey: string; nextRowKey: string } | null = null;
  let pages = 0;
  let lastStatus = 0;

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
    const { status, xml, url } = await fetchPage(params);
    lastStatus = status;
    if (pages === 1) console.log("GET", url.replace(KEY!, "***"), "→", status);
    if (status >= 400) {
      console.log(xml.slice(0, 1500));
      break;
    }
    all.push(...extractInvoices(xml));
    token = continuation(xml);
  } while (token && pages < 50);

  return { all, lastStatus, pages };
}

async function main() {
  if (!USER || !KEY) throw new Error("MYDATA env eksik");
  console.log("user:", USER);

  const today = athensDate();
  let { all, pages } = await pull(today, today);
  console.log(`bugün ${today}: ${all.length} fatura (${pages} sayfa)`);

  if (all.length === 0) {
    const from = daysAgo(3);
    ({ all, pages } = await pull(from, today));
    console.log(`${from}→${today}: ${all.length} fatura (${pages} sayfa)`);
  }

  if (all.length === 0) {
    console.log("Fatura yok.");
    return;
  }

  all.sort((a, b) => Number(a.mark) - Number(b.mark));
  const last = all[all.length - 1];
  console.log("\n=== SON FATURA ===");
  console.log(JSON.stringify(last, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
