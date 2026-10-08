/** Kayıtta saklanan hali: baş/son ve fazla boşluklar temiz. */
export function cleanPartyName(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

/** Karşılaştırma anahtarı — Türkçe büyük/küçük harf duyarsız. */
export function partyNameKey(name: string) {
  return cleanPartyName(name).toLocaleLowerCase("tr-TR");
}
