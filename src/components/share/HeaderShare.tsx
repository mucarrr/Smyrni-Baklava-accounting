"use client";

import { useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { btnGhost } from "@/components/ui/primitives";
import {
  copyShareText,
  shareViaNative,
  shareViaWhatsApp,
  truncateShareText,
  useShareContext,
} from "@/components/share/ShareContext";

const PAGE_LABELS: { href: string; label: string }[] = [
  { href: "/", label: "Özet" },
  { href: "/kasa", label: "Kasa" },
  { href: "/kar-zarar", label: "Kar / zarar" },
  { href: "/tepsi", label: "Günlük satışlar" },
  { href: "/tepsi/sube", label: "Glyfada şube" },
  { href: "/cari/hesap-ozeti", label: "Hesap özeti" },
  { href: "/cari", label: "Cari" },
  { href: "/giderler", label: "Sabit giderler" },
  { href: "/borclar", label: "Borçlar" },
  { href: "/alacaklar", label: "Alacaklar" },
  { href: "/alimlar", label: "Alımlar" },
  { href: "/stok/rapor", label: "Stok raporu" },
  { href: "/stok", label: "Stok" },
  { href: "/urunler/maliyet", label: "Ürün maliyeti" },
  { href: "/urunler", label: "Ürün / reçete" },
];

function pageLabel(pathname: string) {
  const exact = PAGE_LABELS.find((l) => l.href === pathname);
  if (exact) return exact.label;
  const prefix = PAGE_LABELS.find(
    (l) => l.href !== "/" && pathname.startsWith(l.href + "/")
  );
  return prefix?.label ?? "Smyrni Muhasebe";
}

export function HeaderShare() {
  const pathname = usePathname() || "/";
  const { payload } = useShareContext();
  const [msg, setMsg] = useState("");

  const resolved = useMemo(() => {
    const label = pageLabel(pathname);
    const url =
      typeof window !== "undefined" ? window.location.href : pathname;
    if (payload?.text) {
      return {
        title: payload.title || label,
        text: truncateShareText(payload.text),
      };
    }
    return {
      title: `Smyrni — ${label}`,
      text: truncateShareText(`*Smyrni — ${label}*\n${url}`),
    };
  }, [payload, pathname]);

  async function onWhatsApp() {
    shareViaWhatsApp(resolved.text);
    setMsg("WhatsApp açıldı");
    window.setTimeout(() => setMsg(""), 2500);
  }

  async function onShare() {
    const result = await shareViaNative(resolved.title, resolved.text);
    if (result === "shared") setMsg("Paylaşıldı");
    else if (result === "copied") setMsg("Panoya kopyalandı");
    else if (result === "failed") setMsg("Paylaşılamadı");
    window.setTimeout(() => setMsg(""), 2500);
  }

  async function onCopy() {
    try {
      await copyShareText(resolved.text);
      setMsg("Kopyalandı");
    } catch {
      setMsg("Kopyalanamadı");
    }
    window.setTimeout(() => setMsg(""), 2500);
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button type="button" className={`${btnGhost} px-2 py-1 text-xs`} onClick={onWhatsApp}>
        WhatsApp
      </button>
      <button type="button" className={`${btnGhost} px-2 py-1 text-xs`} onClick={onShare}>
        Paylaş
      </button>
      <button type="button" className={`${btnGhost} px-2 py-1 text-xs`} onClick={onCopy}>
        Kopyala
      </button>
      {msg ? (
        <span className="text-xs text-(--accent)">{msg}</span>
      ) : null}
    </div>
  );
}
