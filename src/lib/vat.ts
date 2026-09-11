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
