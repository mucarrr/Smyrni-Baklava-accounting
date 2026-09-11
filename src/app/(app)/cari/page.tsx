"use client";

import { useEffect, useState } from "react";
import {
  PageHeader,
  Panel,
  Field,
  inputClass,
  btnPrimary,
} from "@/components/ui/primitives";

type Party = {
  _id: string;
  name: string;
  type: string;
  code?: string;
  notes?: string;
};

const typeLabel: Record<string, string> = {
  supplier: "Tedarikçi",
  store: "Şube",
  wholesale: "Toptan",
  staff: "Personel",
};

export default function CariPage() {
  const [items, setItems] = useState<Party[]>([]);
  const [name, setName] = useState("");
  const [type, setType] = useState("store");
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");

  async function load() {
    const res = await fetch("/api/parties");
    if (res.ok) setItems(await res.json());
  }

  useEffect(() => {
    load();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/parties", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, type, code }),
    });
    if (!res.ok) {
      setMsg("Kaydedilemedi");
      return;
    }
    setName("");
    setCode("");
    setMsg("Cari eklendi");
    load();
  }

  return (
    <div>
      <PageHeader
        title="Cari"
        description="Tedarikçi, şube, toptan. Borç/alacak hareketleri alım ve tepsi üzerinden oluşur."
      />
      {msg ? <p className="mb-3 text-sm text-(--accent)">{msg}</p> : null}

      <Panel className="mb-4">
        <form onSubmit={submit} className="grid gap-3 md:grid-cols-4">
          <Field label="Ad">
            <input
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </Field>
          <Field label="Tür">
            <select
              className={inputClass}
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              {Object.entries(typeLabel).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Kod (opsiyonel)">
            <input
              className={inputClass}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </Field>
          <div className="flex items-end">
            <button className={btnPrimary} type="submit">
              Ekle
            </button>
          </div>
        </form>
      </Panel>

      <Panel className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-(--muted)">
            <tr>
              <th className="pb-2">Ad</th>
              <th className="pb-2">Tür</th>
              <th className="pb-2">Kod</th>
            </tr>
          </thead>
          <tbody>
            {items.map((p) => (
              <tr key={p._id} className="border-t border-(--line)">
                <td className="py-2">{p.name}</td>
                <td className="py-2">{typeLabel[p.type] ?? p.type}</td>
                <td className="py-2">{p.code || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
