import Link from "next/link";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { cn } from "@/lib/utils";

const links = [
  { href: "/", label: "Özet" },
  { href: "/stok", label: "Stok" },
  { href: "/alimlar", label: "Alımlar" },
  { href: "/tepsi", label: "Günlük tepsi" },
  { href: "/cari", label: "Cari" },
  { href: "/urunler", label: "Ürün / reçete" },
];

export function AppShell({
  children,
  userName,
}: {
  children: React.ReactNode;
  userName?: string | null;
}) {
  return (
    <div className="min-h-screen bg-(--bg) text-(--ink)">
      <header className="border-b border-(--line) bg-(--panel)">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <p className="text-xs tracking-[0.18em] text-(--muted) uppercase">
              Symrni
            </p>
            <h1 className="font-display text-xl">
              İmalathane Muhasebe
            </h1>
          </div>
          <div className="flex items-center gap-3 text-sm text-(--muted)">
            <span>{userName}</span>
            <SignOutButton />
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-3">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={cn(
                "whitespace-nowrap rounded px-3 py-1.5 text-sm",
                "hover:bg-(--accent-soft) hover:text-(--accent)"
              )}
            >
              {l.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
