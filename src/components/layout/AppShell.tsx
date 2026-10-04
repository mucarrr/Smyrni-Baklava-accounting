import Image from "next/image";
import Link from "next/link";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { ReadOnlyLock } from "@/components/auth/ReadOnlyLock";
import { ShareProvider } from "@/components/share/ShareContext";
import { HeaderShare } from "@/components/share/HeaderShare";
import { cn } from "@/lib/utils";

const links = [
  { href: "/", label: "Özet" },
  { href: "/hareketler", label: "Son hareketler" },
  { href: "/kasa", label: "Kasa" },
  { href: "/kar-zarar", label: "Kar / zarar" },
  { href: "/tepsi", label: "Günlük satışlar" },
  { href: "/tepsi/aylik", label: "Aylık satışlar" },

  { href: "/cari", label: "Cari" },
  { href: "/cari/hesap-ozeti", label: "Hesap özeti" },
  { href: "/giderler", label: "Sabit giderler" },
  { href: "/borclar", label: "Borçlar" },
  { href: "/alacaklar", label: "Alacaklar" },
  { href: "/alimlar", label: "Alımlar" },
  { href: "/stok", label: "Stok" },
  { href: "/urunler", label: "Ürün / reçete" },
  { href: "/urunler/maliyet", label: "Ürün maliyeti" },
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
          <nav className="mx-auto flex max-w-6xl gap-0.5 overflow-x-auto px-4 pb-3">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className={cn(
                  "shrink-0 whitespace-nowrap rounded px-2.5 py-1.5 text-sm",
                  "hover:bg-(--accent-soft) hover:text-(--accent)"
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
