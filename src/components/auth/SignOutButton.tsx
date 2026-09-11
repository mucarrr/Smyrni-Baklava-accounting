"use client";

import { signOut } from "next-auth/react";

export function SignOutButton() {
  return (
    <button
      type="button"
      onClick={() => signOut({ callbackUrl: "/giris" })}
      className="rounded border border-(--line) px-2 py-1 hover:bg-(--bg)"
    >
      Çıkış
    </button>
  );
}
