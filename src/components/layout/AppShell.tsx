import Image from "next/image";
import Link from "next/link";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { ReadOnlyLock } from "@/components/auth/ReadOnlyLock";
import { ShareProvider } from "@/components/share/ShareContext";
import { HeaderShare } from "@/components/share/HeaderShare";
import { cn } from "@/lib/utils";

const links = [
  { href: "/", label: "Özet", tone: "bg-[#e7f0f8] text-[#163a66]" },
  { href: "/hareketler", label: "Son hareketler", tone: "bg-[#e7f0f8] text-[#163a66]" },
  { href: "/kasa", label: "Kasa", tone: "bg-[#e7f3ec] text-[#143d2b]" },
  { href: "/kar-zarar", label: "Kar / zarar", tone: "bg-[#e7f3ec] text-[#143d2b]" },
  { href: "/tepsi", label: "Günlük satışlar", tone: "bg-[#e7f3ec] text-[#143d2b]" },
  { href: "/tepsi/sube", label: "Glyfada şube", tone: "bg-[#e7f3ec] text-[#143d2b]" },
  { href: "/tepsi/aylik", label: "Aylık satışlar", tone: "bg-[#e7f3ec] text-[#143d2b]" },
  { href: "/cari", label: "Cari", tone: "bg-[#e7f0f8] text-[#163a66]" },
  { href: "/cari/hesap-ozeti", label: "Hesap özeti", tone: "bg-[#e7f0f8] text-[#163a66]" },
  { href: "/giderler", label: "Sabit giderler", tone: "bg-[#f7eef2] text-[#6b3a4e]" },
  { href: "/borclar", label: "Borçlar", tone: "bg-[#f7eef2] text-[#6b3a4e]" },
  { href: "/alacaklar", label: "Alacaklar", tone: "bg-[#e7f3ec] text-[#143d2b]" },
  { href: "/alimlar", label: "Alımlar", tone: "bg-[#fbf3df] text-[#5c3b08]" },
  { href: "/stok", label: "Stok", tone: "bg-[#e7f3ec] text-[#143d2b]" },
  { href: "/urunler", label: "Ürün / reçete", tone: "bg-[#fbf3df] text-[#5c3b08]" },
  { href: "/urunler/maliyet", label: "Ürün maliyeti", tone: "bg-[#fbf3df] text-[#5c3b08]" },
];

export function AppShell({
  children,
  userName,
  readOnly,
}: {
  children: React.ReactNode;
  userName?: string | null;
  readOnly?: boolean;
}) {
  return (
    <ShareProvider>
      <div className="min-h-screen bg-(--bg) text-(--ink)">
        <header className="sticky top-0 z-40 border-b border-(--line) bg-(--panel) print:hidden">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <Link href="/" className="inline-flex items-center">
              <Image
                src="/smyrni-logo.png"
                alt="Smyrni Baklava"
                width={220}
                height={66}
                className="h-10 w-auto sm:h-12"
                priority
              />
            </Link>
            <div className="flex flex-wrap items-center gap-3 text-sm text-(--muted)">
              <HeaderShare />
              <span>{userName}</span>
              <SignOutButton />
            </div>
          </div>
          <nav className="mx-auto grid max-w-6xl grid-cols-8 gap-0.5 px-4 pb-3">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className={cn(
                  "rounded px-1.5 py-1.5 text-center text-xs leading-tight sm:px-2 sm:text-sm",
                  l.tone,
                  "hover:opacity-80"
                )}
              >
                {l.label}
              </Link>
            ))}
          </nav>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6 print:max-w-none print:px-0 print:py-0">
          {readOnly ? <ReadOnlyLock /> : null}
          {children}
        </main>
      </div>
    </ShareProvider>
  );
}
