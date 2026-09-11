import { connectDb } from "@/lib/mongodb";
import { Material } from "@/lib/models/Material";
import { Party } from "@/lib/models/Party";
import { Sale } from "@/lib/models/Sale";
import { Purchase } from "@/lib/models/Purchase";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { formatEur } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  let materialCount = 0;
  let storeCount = 0;
  let todaySales = 0;
  let openPurchases = 0;
  let dbOk = true;

  try {
    await connectDb();
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setHours(23, 59, 59, 999);

    [materialCount, storeCount, todaySales, openPurchases] = await Promise.all([
      Material.countDocuments({ active: true }),
      Party.countDocuments({ type: "store", active: true }),
      Sale.aggregate([
        { $match: { date: { $gte: start, $lte: end } } },
        { $group: { _id: null, t: { $sum: "$totalRevenue" } } },
      ]).then((r) => r[0]?.t ?? 0),
      Purchase.aggregate([
        {
          $group: {
            _id: null,
            t: { $sum: { $subtract: ["$totalGross", "$paidAmount"] } },
          },
        },
      ]).then((r) => r[0]?.t ?? 0),
    ]);
  } catch {
    dbOk = false;
  }

  return (
    <div>
      <PageHeader
        title="Özet"
        description="Stok, tepsi sevkiyatı ve cari — EUR · son alım maliyet"
      />
      {!dbOk ? (
        <Panel className="mb-4 border-amber-400 bg-amber-50 text-amber-950">
          MongoDB bağlantısı yok. `.env.local` içine `MONGODB_URI` ekle.
        </Panel>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Aktif hammadde" value={String(materialCount)} />
        <Stat label="Şube" value={String(storeCount)} />
        <Stat label="Bugün ciro" value={formatEur(todaySales)} />
        <Stat label="Tedarikçi kalan" value={formatEur(openPurchases)} />
      </div>
      <Panel className="mt-6">
        <h3 className="font-medium">Hızlı başlangıç</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-(--muted)">
          <li>Stok → hammadde ekle, açılış stoğu gir</li>
          <li>Cari → tedarikçi / şube tanımla</li>
          <li>Alımlar → fatura ile giriş (son alım fiyatı güncellenir)</li>
          <li>Ürün / reçete → tepsi başına BOM</li>
          <li>Günlük tepsi → şube sevkiyatı (COGS + stok düşümü)</li>
        </ol>
      </Panel>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Panel>
      <p className="text-xs tracking-wide text-(--muted) uppercase">
        {label}
      </p>
      <p className="mt-2 font-display text-2xl">
        {value}
      </p>
    </Panel>
  );
}
