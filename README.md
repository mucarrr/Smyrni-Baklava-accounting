# Symrni Accounting

İmalathane muhasebe — stok, alım, reçete, günlük tepsi, cari. Ayrı platform, EUR, UI Türkçe.

## Kurulum

```bash
cp .env.example .env.local
# MONGODB_URI, AUTH_SECRET, SEED_* doldur

npm install
npx tsx --env-file=.env.local scripts/seed-user.ts
npm run dev
```

http://localhost:3000 → `/giris`

## v1 akış

1. Stok: hammadde + açılış
2. Cari: tedarikçi / şube
3. Alımlar: fatura → stok + borç (son alım fiyatı)
4. Ürün / reçete: tepsi başına BOM
5. Günlük tepsi: şube sevkiyatı → COGS + stok düşümü

## Maliyet

Son alım birim fiyatı (KDV hariç). FIFO/ortalama yok.
