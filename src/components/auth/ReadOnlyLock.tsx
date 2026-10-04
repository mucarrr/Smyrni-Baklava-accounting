"use client";

import { useEffect } from "react";

const WRITE_BTN =
  /sil|düzelt|düzenle|kaydet|güncelle|ekle|ödeme|vazgeç/i;

/** Görüntüleme hesabında kayıt formlarını ve düzelt/sil düğmelerini gizler. */
export function ReadOnlyLock() {
  useEffect(() => {
    function apply(root: ParentNode) {
      root.querySelectorAll("form").forEach((node) => {
        if (!(node instanceof HTMLFormElement)) return;
        if (node.dataset.view === "1") return;
        node.hidden = true;
      });
      root.querySelectorAll("button").forEach((node) => {
        if (!(node instanceof HTMLButtonElement)) return;
        if (node.closest("[data-view]")) return;
        if (node.closest("form")) return;
        const label = (node.textContent || "")
          .trim()
          .toLocaleLowerCase("tr-TR");
        if (WRITE_BTN.test(label)) node.hidden = true;
      });
    }

    apply(document);
    const obs = new MutationObserver(() => apply(document));
    obs.observe(document.body, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, []);

  return (
    <p className="mb-4 rounded-md border border-[#1d4e89] bg-[#e7f0f8] px-3 py-2 text-sm text-[#163a66] print:hidden">
      Bu hesap yalnızca görüntüleyebilir. Kayıt, düzeltme ve silme kapalı.
    </p>
  );
}
