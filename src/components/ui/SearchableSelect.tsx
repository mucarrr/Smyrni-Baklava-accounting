"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { inputClass } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export type SearchableOption = {
  value: string;
  label: string;
  /** Ek arama metni (kod vb.) — label’a eklenir */
  keywords?: string;
};

type Props = {
  options: SearchableOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  emptyText?: string;
};

function norm(s: string) {
  // ASCII I → ı (tr-TR); aramada i/ı aynı sayılsın (MALIYE ~ maliye)
  return s.toLocaleLowerCase("tr-TR").replaceAll("ı", "i").trim();
}

export function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = "Ara / seç…",
  required,
  emptyText = "Sonuç yok",
}: Props) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);

  const selected = options.find((o) => o.value === value);

  const filtered = useMemo(() => {
    const q = norm(query);
    if (!q) return options;
    const tokens = q.split(/\s+/).filter(Boolean);
    const scored = options
      .map((o) => {
        const label = norm(o.label);
        const hay = norm(`${o.label} ${o.keywords ?? ""}`);
        if (!tokens.every((t) => hay.includes(t))) return null;
        const starts = tokens.every((t) =>
          label.split(/\s+/).some((w) => w.startsWith(t))
        )
          ? 0
          : 1;
        return { o, starts };
      })
      .filter((x): x is { o: SearchableOption; starts: number } => Boolean(x));
    scored.sort((a, b) => a.starts - b.starts);
    return scored.map((x) => x.o);
  }, [options, query]);

  useEffect(() => {
    setHighlight(0);
  }, [query]);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  function pick(opt: SearchableOption) {
    onChange(opt.value);
    setQuery("");
    setOpen(false);
  }

  function onFocus() {
    setOpen(true);
    setQuery("");
  }

  function onBlur(e: React.FocusEvent) {
    // Liste içindeki option’a geçişte kapanmasın
    if (rootRef.current?.contains(e.relatedTarget as Node)) return;
    setOpen(false);
    setQuery("");
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open && (e.key === "ArrowDown" || e.key === "Enter")) {
      setOpen(true);
      return;
    }
    if (e.key === "Escape") {
      setOpen(false);
      setQuery("");
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, Math.max(filtered.length - 1, 0)));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const opt = filtered[highlight];
      if (opt) pick(opt);
    }
  }

  const showLabel = open ? query : (selected?.label ?? "");

  return (
    <div ref={rootRef} className="relative">
      <input
        ref={inputRef}
        className={inputClass}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder={selected ? selected.label : placeholder}
        value={showLabel}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          if (value) onChange("");
        }}
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
      {/* native required için gizli alan */}
      <input
        tabIndex={-1}
        className="pointer-events-none absolute h-0 w-0 opacity-0"
        value={value}
        onChange={() => {}}
        required={required}
      />
      {open ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded border border-(--line) bg-white py-1 text-sm shadow-sm"
        >
          {filtered.length ? (
            filtered.map((opt, i) => (
              <li key={opt.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={opt.value === value}
                  tabIndex={-1}
                  className={cn(
                    "block w-full px-3 py-2 text-left hover:bg-(--bg)",
                    i === highlight && "bg-(--bg)",
                    opt.value === value && "font-medium"
                  )}
                  onMouseEnter={() => setHighlight(i)}
                  onMouseDown={(e) => {
                    // Input blur olmasın; click kaçmasın — seç + kapat
                    e.preventDefault();
                    pick(opt);
                  }}
                >
                  {opt.label}
                </button>
              </li>
            ))
          ) : (
            <li className="px-3 py-2 text-(--muted)">{emptyText}</li>
          )}
        </ul>
      ) : null}
    </div>
  );
}
