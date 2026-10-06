import Link from "next/link";
import { connectDb } from "@/lib/mongodb";
import { Material } from "@/lib/models/Material";
import { Party } from "@/lib/models/Party";
import { Product, Recipe } from "@/lib/models/Product";
import { Sale } from "@/lib/models/Sale";
import { Purchase } from "@/lib/models/Purchase";
import { Expense, Payment } from "@/lib/models/Payment";
import { StockMovement } from "@/lib/models/StockMovement";
import { auth } from "@/lib/auth";
import { applyRecurringForMonth } from "@/lib/expenses-recurring";
import { PageHeader, Panel } from "@/components/ui/primitives";
import {
  formatEur,
  formatDateTr,
  currentMonthInput,
  todayInputValue,
} from "@/lib/utils";
import { grossFromNet, roundMoney } from "@/lib/vat";

export const dynamic = "force-dynamic";

function dayBounds(day: string) {
  return {
    start: new Date(`${day}T00:00:00.000Z`),
    end: new Date(`${day}T23:59:59.999Z`),
  };
}

function monthBounds(month: string) {
  const [y, m] = month.split("-").map(Number);
  return {
    start: new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0)),
    end: new Date(Date.UTC(y, m, 1, 0, 0, 0, 0)),
  };
}

export default async function DashboardPage() {
  const today = todayInputValue();
  const month = currentMonthInput();
  const { start: dayStart, end: dayEnd } = dayBounds(today);
  const { start: monthStart, end: monthEnd } = monthBounds(month);

  let dbOk = true;
  let materialCount = 0;
  let storeCount = 0;
  let wholesaleCount = 0;
  let wholesaleTeoCount = 0;
  let productCount = 0;
  let recipeCount = 0;

  let todaySales = 0;
  let todayCollected = 0;
  let monthSales = 0;
  let monthCollected = 0;
  let monthSalesCount = 0;
  let monthUninvoiced = 0;

  let supplierOpen = 0;
  let expenseOpen = 0;
  let customerOpen = 0;

  let gelirNakit = 0;
  let gelirBanka = 0;
  let giderNakit = 0;
  let giderBanka = 0;

  let plGelir = 0;
  let plHammadde = 0;
  let plGider = 0;

  let recentSales: {
    id: string;
    date: Date;
    name: string;
    revenue: number;
    remaining: number;
    invoiced: boolean;
  }[] = [];

  try {
    await connectDb();
    const session = await auth();
    if (session?.user?.role !== "viewer") {
      try {
        await applyRecurringForMonth(month);
      } catch {
        /* şablon yoksa sorun değil */
      }
    }

    const [
      mats,
      stores,
      wholesales,
      wholesaleTeos,
      products,
      recipes,
      todaySaleAgg,
      monthSaleAgg,
      todayPayAgg,
      monthPayAgg,
      purchases,
      allExpenses,
      monthExpenses,
      openSales,
      monthPayments,
      monthConsumes,
      salesRecent,
    ] = await Promise.all([
      Material.countDocuments({ active: true }),
      Party.countDocuments({ type: "store", active: true }),
      Party.countDocuments({ type: "wholesale", active: true }),
      Party.countDocuments({ type: "wholesale_teo", active: true }),
      Product.countDocuments({ active: true }),
      Recipe.countDocuments(),
      Sale.aggregate([
        {
          $match: {
            date: { $gte: dayStart, $lte: dayEnd },
            isOpening: { $ne: true },
          },
        },
        {
          $group: {
            _id: null,
            revenue: { $sum: "$totalRevenue" },
            paid: { $sum: "$paidAmount" },
          },
        },
      ]),
      Sale.aggregate([
        {
          $match: {
            date: { $gte: monthStart, $lt: monthEnd },
            isOpening: { $ne: true },
          },
        },
        {
          $group: {
            _id: null,
            revenue: { $sum: "$totalRevenue" },
            paid: { $sum: "$paidAmount" },
            count: { $sum: 1 },
            uninvoiced: {
              $sum: { $cond: [{ $eq: ["$invoiced", false] }, 1, 0] },
            },
          },
        },
      ]),
      Payment.aggregate([
        {
          $match: {
            direction: "receive",
            date: { $gte: dayStart, $lte: dayEnd },
          },
        },
        { $group: { _id: null, t: { $sum: "$amount" } } },
      ]),
      Payment.aggregate([
        {
          $match: {
            direction: "receive",
            date: { $gte: monthStart, $lt: monthEnd },
          },
        },
        { $group: { _id: null, t: { $sum: "$amount" } } },
      ]),
      Purchase.find().select("totalGross paidAmount").lean(),
      Expense.find().select("amountNet vatRate paidAmount").lean(),
      Expense.find({
        date: { $gte: monthStart, $lt: monthEnd },
        isOpening: { $ne: true },
      })
        .select("amountNet vatRate")
        .lean(),
      Sale.find().select("totalRevenue paidAmount").lean(),
      Payment.find({
        date: { $gte: monthStart, $lt: monthEnd },
      })
        .select("direction method amount")
        .lean(),
      StockMovement.find({
        date: { $gte: monthStart, $lt: monthEnd },
        type: "consume",
      })
        .select("qty unitPrice vatRate materialId")
        .lean(),
      Sale.find()
        .sort({ date: -1 })
        .limit(8)
        .populate("partyId", "name")
        .lean(),
    ]);

    materialCount = mats;
    storeCount = stores;
    wholesaleCount = wholesales;
    wholesaleTeoCount = wholesaleTeos;
    productCount = products;
    recipeCount = recipes;

    todaySales = roundMoney(todaySaleAgg[0]?.revenue ?? 0);
    monthSales = roundMoney(monthSaleAgg[0]?.revenue ?? 0);
    monthSalesCount = monthSaleAgg[0]?.count ?? 0;
    monthUninvoiced = monthSaleAgg[0]?.uninvoiced ?? 0;
    todayCollected = roundMoney(todayPayAgg[0]?.t ?? 0);
    monthCollected = roundMoney(monthPayAgg[0]?.t ?? 0);

    supplierOpen = roundMoney(
      purchases.reduce((s, p) => {
        const rem = (p.totalGross ?? 0) - (p.paidAmount ?? 0);
        return s + (rem > 0 ? rem : 0);
      }, 0)
    );

    expenseOpen = roundMoney(
      allExpenses.reduce((s, e) => {
        const total = grossFromNet(e.amountNet ?? 0, e.vatRate ?? 0);
        const rem = total - (e.paidAmount ?? 0);
        return s + (rem > 0 ? rem : 0);
      }, 0)
    );

    customerOpen = roundMoney(
      openSales.reduce((s, sale) => {
        const rem = (sale.totalRevenue ?? 0) - (sale.paidAmount ?? 0);
        return s + (rem > 0 ? rem : 0);
      }, 0)
    );

    for (const p of monthPayments) {
      const amount = roundMoney(p.amount ?? 0);
      const bank = p.method === "bank";
      if (p.direction === "receive") {
        if (bank) gelirBanka += amount;
        else gelirNakit += amount;
      } else {
        if (bank) giderBanka += amount;
        else giderNakit += amount;
      }
    }
    gelirNakit = roundMoney(gelirNakit);
    gelirBanka = roundMoney(gelirBanka);
    giderNakit = roundMoney(giderNakit);
    giderBanka = roundMoney(giderBanka);

    plGelir = monthSales;
    plGider = roundMoney(
      monthExpenses.reduce(
        (s, e) => s + grossFromNet(e.amountNet ?? 0, e.vatRate ?? 0),
        0
      )
    );

    const matIds = [
      ...new Set(monthConsumes.map((x) => String(x.materialId))),
    ];
    const matsForPrice = await Material.find({ _id: { $in: matIds } })
      .select("lastPurchasePrice vatRate")
      .lean();
    const matById = new Map(matsForPrice.map((m) => [String(m._id), m]));
    plHammadde = roundMoney(
      monthConsumes.reduce((s, mov) => {
        const mat = matById.get(String(mov.materialId));
        const qty = Math.abs(mov.qty ?? 0);
        const unitPrice = mov.unitPrice ?? mat?.lastPurchasePrice ?? 0;
        const vat =
          mov.vatRate === 0 || mov.vatRate === 0.13 || mov.vatRate === 0.24
            ? mov.vatRate
            : mat?.vatRate === 0 || mat?.vatRate === 0.24
              ? mat.vatRate
              : 0.13;
        return s + qty * grossFromNet(unitPrice, vat);
      }, 0)
    );

    recentSales = salesRecent.map((s) => {
      const party =
        s.partyId && typeof s.partyId === "object" && "name" in s.partyId
          ? String((s.partyId as { name?: string }).name ?? "—")
          : "—";
      const revenue = roundMoney(s.totalRevenue ?? 0);
      const paid = roundMoney(s.paidAmount ?? 0);
      return {
        id: String(s._id),
        date: s.date,
        name: party,
        revenue,
        remaining: roundMoney(revenue - paid),
        invoiced: s.invoiced !== false,
      };
    });
  } catch {
    dbOk = false;
  }

  const gelirToplam = roundMoney(gelirNakit + gelirBanka);
  const giderToplam = roundMoney(giderNakit + giderBanka);
  const kasaNet = roundMoney(gelirToplam - giderToplam);
  const borcToplam = roundMoney(supplierOpen + expenseOpen);
  const plBrutKar = roundMoney(plGelir - plHammadde);
  const plKar = roundMoney(plBrutKar - plGider);

  const monthLabel = monthStart.toLocaleDateString("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  const shortcuts = [
    { href: "/hareketler", label: "Son hareketler" },
    { href: "/tepsi", label: "Günlük satışlar" },
    { href: "/kar-zarar", label: "Kar / zarar" },
    { href: "/kasa", label: "Kasa" },
    { href: "/cari/hesap-ozeti", label: "Hesap özeti" },
    { href: "/alacaklar", label: "Alacaklar" },
    { href: "/borclar", label: "Borçlar" },
    { href: "/alimlar", label: "Alımlar" },
    { href: "/stok", label: "Stok" },
    { href: "/stok/rapor", label: "Stok raporu" },
    { href: "/giderler", label: "Sabit giderler" },
    { href: "/urunler", label: "Ürün / reçete" },
    { href: "/urunler/maliyet", label: "Ürün maliyeti" },
  ];

  return (
    <div>
      <PageHeader
        title="Özet"
        description={`${monthLabel} · bugün ${formatDateTr(today)} · EUR · brüt`}
      />

      {!dbOk ? (
        <Panel className="mb-4 border-amber-400 bg-amber-50 text-amber-950">
          MongoDB bağlantısı yok. `.env.local` içine `MONGODB_URI` ekle.
        </Panel>
      ) : null}

      <section className="mb-6">
        <h3 className="mb-2 rounded-md bg-[#1f6b4a] px-3 py-2 text-sm font-semibold text-white">
          Bugün
        </h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Ciro (brüt)"
            value={formatEur(todaySales)}
            href="/tepsi"
            tone="green"
          />
          <Stat
            label="Tahsilat"
            value={formatEur(todayCollected)}
            href="/tepsi"
            tone="blue"
          />
          <Stat
            label="Açık alacak"
            value={formatEur(customerOpen)}
            href="/alacaklar"
            tone="gold"
          />
          <Stat
            label="Açık borç"
            value={formatEur(borcToplam)}
            href="/borclar"
            tone="rose"
          />
        </div>
      </section>

      <section className="mb-6">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="rounded-md bg-[#1d4e89] px-3 py-2 text-sm font-semibold text-white">
            Bu ay — {monthLabel}
          </h3>
          <Link
            href={`/kar-zarar?month=${encodeURIComponent(month)}`}
            className="text-sm text-(--accent) hover:underline"
          >
            Kar / zarar →
          </Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Ciro (brüt)"
            value={formatEur(monthSales)}
            href="/tepsi"
            tone="green"
            hint={
              monthSalesCount
                ? `${monthSalesCount} satış${
                    monthUninvoiced
                      ? ` · ${monthUninvoiced} faturasız`
                      : ""
                  }`
                : undefined
            }
          />
          <Stat
            label="Tahsilat"
            value={formatEur(monthCollected)}
            href="/kasa"
            tone="blue"
          />
          <Stat
            label="Kar / zarar"
            value={formatEur(plKar)}
            href={`/kar-zarar?month=${encodeURIComponent(month)}`}
            emphasize={plKar < 0}
            tone="total"
          />
          <Stat
            label="Kasa net"
            value={formatEur(kasaNet)}
            href="/kasa"
            tone="blue"
          />
        </div>
      </section>

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <Panel>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="rounded-md bg-[#1f6b4a] px-3 py-1.5 text-sm font-semibold text-white">
              Kar / zarar (brüt)
            </h3>
            <Link
              href={`/kar-zarar?month=${encodeURIComponent(month)}`}
              className="text-sm text-(--accent) hover:underline"
            >
              Detay →
            </Link>
          </div>
          <dl className="space-y-2 text-sm">
            <Row label="Satış geliri" value={formatEur(plGelir)} />
            <Row label="(−) Hammadde" value={formatEur(plHammadde)} />
            <Row label="Brüt kar" value={formatEur(plBrutKar)} />
            <Row label="(−) Giderler" value={formatEur(plGider)} />
            <Row label="Kar / zarar" value={formatEur(plKar)} strong />
          </dl>
        </Panel>

        <Panel>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="rounded-md bg-[#9a6412] px-3 py-1.5 text-sm font-semibold text-white">
              Borç / alacak
            </h3>
            <div className="flex gap-2 text-sm">
              <Link
                href="/alacaklar"
                className="text-(--accent) hover:underline"
              >
                Alacaklar
              </Link>
              <Link href="/borclar" className="text-(--accent) hover:underline">
                Borçlar
              </Link>
            </div>
          </div>
          <dl className="space-y-2 text-sm">
            <Row label="Tedarikçi kalan" value={formatEur(supplierOpen)} />
            <Row label="Sabit gider kalan" value={formatEur(expenseOpen)} />
            <Row label="Müşteri alacak" value={formatEur(customerOpen)} />
            <Row
              label="Net pozisyon (alacak − borç)"
              value={formatEur(roundMoney(customerOpen - borcToplam))}
              strong
            />
          </dl>
        </Panel>

        <Panel>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="rounded-md bg-[#1d4e89] px-3 py-1.5 text-sm font-semibold text-white">
              Kasa ({monthLabel})
            </h3>
            <Link
              href="/kasa"
              className="text-sm text-(--accent) hover:underline"
            >
              Kasa →
            </Link>
          </div>
          <dl className="space-y-2 text-sm">
            <Row
              label="Gelir nakit / banka"
              value={`${formatEur(gelirNakit)} / ${formatEur(gelirBanka)}`}
            />
            <Row
              label="Gider nakit / banka"
              value={`${formatEur(giderNakit)} / ${formatEur(giderBanka)}`}
            />
            <Row label="Gelir toplam" value={formatEur(gelirToplam)} />
            <Row label="Gider toplam" value={formatEur(giderToplam)} />
            <Row label="Ay net" value={formatEur(kasaNet)} strong />
          </dl>
        </Panel>
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Panel>
          <h3 className="mb-3 rounded-md bg-[#1d4e89] px-3 py-1.5 text-sm font-semibold text-white">
            Kayıtlar
          </h3>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <Row label="Hammadde" value={String(materialCount)} />
            <Row label="Şube" value={String(storeCount)} />
            <Row label="Toptan" value={String(wholesaleCount)} />
            <Row label="Toptan TEO" value={String(wholesaleTeoCount)} />
            <Row
              label="Ürün / reçete"
              value={`${productCount} / ${recipeCount}`}
            />
          </dl>
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            <Link href="/cari" className="text-(--accent) hover:underline">
              Cari →
            </Link>
            <Link
              href="/cari/hesap-ozeti"
              className="text-(--accent) hover:underline"
            >
              Hesap özeti →
            </Link>
            <Link href="/stok/rapor" className="text-(--accent) hover:underline">
              Stok raporu →
            </Link>
          </div>
        </Panel>

        <Panel>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="rounded-md bg-[#1f6b4a] px-3 py-1.5 text-sm font-semibold text-white">
              Son satışlar
            </h3>
            <Link
              href="/tepsi"
              className="text-sm text-(--accent) hover:underline"
            >
              Tümü →
            </Link>
          </div>
          {recentSales.length === 0 ? (
            <p className="text-sm text-(--muted)">Henüz satış yok.</p>
          ) : (
            <ul className="divide-y divide-(--line) text-sm">
              {recentSales.map((s) => (
                <li
                  key={s.id}
                  className="flex flex-wrap items-baseline justify-between gap-2 py-2"
                >
                  <span>
                    <span className="text-(--muted)">
                      {formatDateTr(s.date)}
                    </span>
                    <span className="mx-1.5">·</span>
                    {s.name}
                    {!s.invoiced ? (
                      <span className="ml-1.5 text-xs text-(--muted)">
                        (faturasız)
                      </span>
                    ) : null}
                  </span>
                  <span className="tabular-nums">
                    {formatEur(s.revenue)}
                    {s.remaining > 0.0001 ? (
                      <span className="ml-2 text-xs text-amber-700">
                        kalan {formatEur(s.remaining)}
                      </span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel>
        <h3 className="mb-3 rounded-md bg-[#9a6412] px-3 py-1.5 text-sm font-semibold text-white">
          Hızlı git
        </h3>
        <div className="flex flex-wrap gap-2">
          {shortcuts.map((s) => (
            <Link
              key={s.href}
              href={s.href}
              className="rounded border border-(--line) bg-(--bg) px-3 py-1.5 text-sm hover:border-(--accent) hover:text-(--accent)"
            >
              {s.label}
            </Link>
          ))}
        </div>
      </Panel>
    </div>
  );
}

const STAT_TONE = {
  gold: { bar: "#9a6412", soft: "#fbf3df", ink: "#5c3b08" },
  green: { bar: "#1f6b4a", soft: "#e7f3ec", ink: "#143d2b" },
  blue: { bar: "#1d4e89", soft: "#e7f0f8", ink: "#163a66" },
  rose: { bar: "#6b3a4e", soft: "#f7eef2", ink: "#6b3a4e" },
  total: { bar: "#143d2b", soft: "#1f6b4a", ink: "#ffffff" },
} as const;

function Stat({
  label,
  value,
  href,
  hint,
  emphasize,
  tone = "blue",
}: {
  label: string;
  value: string;
  href?: string;
  hint?: string;
  emphasize?: boolean;
  tone?: keyof typeof STAT_TONE;
}) {
  const colors = STAT_TONE[tone];
  const inner = (
    <>
      <div
        className="mb-2 h-1 w-8 rounded-full"
        style={{ background: colors.bar }}
      />
      <p className="text-xs tracking-wide uppercase">{label}</p>
      <p
        className={`mt-2 font-display text-2xl tabular-nums ${
          emphasize ? "text-red-300" : ""
        }`}
      >
        {value}
      </p>
      {hint ? <p className="mt-1 text-xs opacity-80">{hint}</p> : null}
    </>
  );
  const box = (
    <div
      className="rounded-lg border px-3 py-3"
      style={{
        background: colors.soft,
        color: colors.ink,
        borderColor: colors.soft,
      }}
    >
      {inner}
    </div>
  );
  if (href) {
    return (
      <Link href={href} className="block">
        {box}
      </Link>
    );
  }
  return box;
}

function Row({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-(--muted)">{label}</dt>
      <dd className={`tabular-nums ${strong ? "font-medium" : ""}`}>{value}</dd>
    </div>
  );
}
