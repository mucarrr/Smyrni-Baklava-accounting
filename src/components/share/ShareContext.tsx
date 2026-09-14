"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export type SharePayload = {
  title: string;
  text: string;
};

type ShareContextValue = {
  payload: SharePayload | null;
  setPayload: (payload: SharePayload | null) => void;
};

const ShareContext = createContext<ShareContextValue | null>(null);

export function ShareProvider({ children }: { children: React.ReactNode }) {
  const [payload, setPayloadState] = useState<SharePayload | null>(null);
  const setPayload = useCallback((next: SharePayload | null) => {
    setPayloadState(next);
  }, []);

  const value = useMemo(
    () => ({ payload, setPayload }),
    [payload, setPayload]
  );

  return (
    <ShareContext.Provider value={value}>{children}</ShareContext.Provider>
  );
}

export function useShareContext() {
  const ctx = useContext(ShareContext);
  if (!ctx) {
    throw new Error("useShareContext: ShareProvider gerekli");
  }
  return ctx;
}

/** Sayfa yüklendiğinde üstteki Paylaş menüsüne metin kaydeder */
export function useRegisterShare(payload: SharePayload | null) {
  const { setPayload } = useShareContext();
  const title = payload?.title ?? "";
  const text = payload?.text ?? "";
  useEffect(() => {
    if (title && text) setPayload({ title, text });
    else setPayload(null);
    return () => setPayload(null);
  }, [setPayload, title, text]);
}

export function truncateShareText(text: string, max = 3500) {
  if (text.length <= max) return text;
  return (
    text.slice(0, max - 80) +
    "\n…\n_(özet kısaltıldı — tam liste için Yazdır / PDF)_"
  );
}

export async function shareViaWhatsApp(text: string) {
  const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
  window.open(url, "_blank", "noopener,noreferrer");
}

export async function shareViaNative(title: string, text: string) {
  if (typeof navigator !== "undefined" && navigator.share) {
    try {
      await navigator.share({ title, text });
      return "shared" as const;
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") {
        return "aborted" as const;
      }
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return "copied" as const;
  } catch {
    return "failed" as const;
  }
}

export async function copyShareText(text: string) {
  await navigator.clipboard.writeText(text);
}
