/** Yunanistan gıda / genel — malzeme veya hareket seviyesinde tutulur */
export const VAT_RATES = [0, 0.13, 0.24] as const;
export type VatRate = (typeof VAT_RATES)[number];

export function vatAmount(net: number, rate: number): number {
  return roundMoney(net * rate);
}

export function grossFromNet(net: number, rate: number): number {
  return roundMoney(net + vatAmount(net, rate));
}

export function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * KDV’yi satır satır değil oran grubu toplamı üzerinden yuvarlar.
 * (Aynı %13’te 11.50+34.50 → tek KDV; satır satır +0.01 sapmasın.)
 */
export function grossFromNetByVatRate(
  lines: { net: number; vatRate: number }[]
): { totalNet: number; totalGross: number } {
  const byRate = new Map<number, number>();
  for (const line of lines) {
    const net = roundMoney(line.net);
    if (Math.abs(net) < 0.0001) continue;
    const rate = line.vatRate || 0;
    byRate.set(rate, roundMoney((byRate.get(rate) ?? 0) + net));
  }
  let totalNet = 0;
  let totalGross = 0;
  for (const [rate, net] of byRate) {
    totalNet = roundMoney(totalNet + net);
    totalGross = roundMoney(
      totalGross + (rate > 0.0001 ? grossFromNet(net, rate) : net)
    );
  }
  return { totalNet, totalGross };
}
