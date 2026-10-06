"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { btnPrimary, Field, inputClass, Panel } from "@/components/ui/primitives";

const APP_PREFIXES = [
  "/hareketler",
  "/kasa",
  "/kar-zarar",
  "/tepsi",
  "/cari",
  "/giderler",
  "/borclar",
  "/alacaklar",
  "/alimlar",
  "/stok",
  "/urunler",
];

/** Başka uygulamanın callback’i (/login/therapist vb.) 404 açmasın. */
function safeNext(raw: string | null): string {
  if (!raw) return "/";
  let path = raw;
  try {
    if (raw.startsWith("http://") || raw.startsWith("https://")) {
      const url = new URL(raw);
      if (url.origin !== window.location.origin) return "/";
      path = `${url.pathname}${url.search}`;
    }
  } catch {
    return "/";
  }
  if (!path.startsWith("/") || path.startsWith("//")) return "/";
  if (path === "/") return "/";
  const ok = APP_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`)
  );
  return ok ? path : "/";
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const res = await signIn("credentials", {
      email,
      password,
      redirect: false,
    });
    setLoading(false);
    if (res?.error) {
      const code = (res as { code?: string }).code;
      setError(
        code === "rate_limited"
          ? "Çok fazla başarısız deneme. 15 dakika sonra tekrar dene."
          : "Kullanıcı adı veya şifre hatalı"
      );
      return;
    }
    router.push(safeNext(params.get("callbackUrl")));
    router.refresh();
  }

  return (
    <Panel className="w-full max-w-md">
      <h1 className="font-display text-2xl">Giriş</h1>
      <p className="mt-1 text-sm text-(--muted)">
        Symrni imalathane muhasebe
      </p>
      <form onSubmit={onSubmit} className="mt-6 space-y-4">
        <Field label="E-posta veya kullanıcı adı">
          <input
            className={inputClass}
            type="text"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="username"
          />
        </Field>
        <Field label="Şifre">
          <input
            className={inputClass}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
          />
        </Field>
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
        <button className={btnPrimary} disabled={loading} type="submit">
          {loading ? "Giriş..." : "Giriş yap"}
        </button>
      </form>
    </Panel>
  );
}
