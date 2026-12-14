"use client";

import { useEffect, useMemo, useState } from "react";
import {
  PageHeader,
  Panel,
  Field,
  inputClass,
  btnPrimary,
  btnGhost,
} from "@/components/ui/primitives";
import { formatEur } from "@/lib/utils";
import { useRegisterShare } from "@/components/share/ShareContext";
import { jsonErrorMessage, readJsonBody } from "@/lib/http";
import { partyNameKey } from "@/lib/party-name";

type Party = {
  _id: string;
  name: string;
  type: string;
  code?: string;
  customerCode?: string;
  notes?: string;
  salaryAmount?: number;
  owned?: boolean;
};

const typeLabel: Record<string, string> = {
  supplier: "Tedarikçi",
  store: "Şube",
  wholesale: "Toptan",
  wholesale_teo: "Toptan TEO",
  person: "Şahıs",
  staff: "Personel",
};

const typeOrder = [
  "store",
  "wholesale",
  "wholesale_teo",
  "person",
  "supplier",
  "staff",
];

export default function CariPage() {
  const [items, setItems] = useState<Party[]>([]);
  const [name, setName] = useState("");
  const [type, setType] = useState("store");
  const [code, setCode] = useState("");
  const [customerCode, setCustomerCode] = useState("");
  const [salaryAmount, setSalaryAmount] = useState("");
  const [owned, setOwned] = useState(false);
  const [msg, setMsg] = useState("");
  const [msgError, setMsgError] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({
    name: "",
    type: "store",
    code: "",
    customerCode: "",
    salaryAmount: "",
    owned: false,
  });
  const [busyId, setBusyId] = useState<string | null>(null);

  const itemsSorted = useMemo(
    () =>
      [...items].sort((a, b) => {
        const ia = typeOrder.indexOf(a.type);
        const ib = typeOrder.indexOf(b.type);
        const oa = ia === -1 ? 99 : ia;
        const ob = ib === -1 ? 99 : ib;
        if (oa !== ob) return oa - ob;
        return a.name.localeCompare(b.name, "tr");
      }),
    [items]
  );

  useRegisterShare(
    itemsSorted.length
      ? {
          title: "Smyrni — Cari listesi",
          text: [
            "*Smyrni — Cari / müşteri listesi*",
            `Tarih: ${new Date().toLocaleDateString("tr-TR")}`,
            `Kayıt: ${itemsSorted.length}`,
            "",
            ...itemsSorted.map(
              (p) =>
                `${typeLabel[p.type] ?? p.type}${
                  p.type === "store" && p.owned ? " (kendi)" : ""
                } · ${p.name}${
                  p.customerCode ? ` · kod ${p.customerCode}` : ""
                }${p.type === "staff" ? ` · maaş ${formatEur(p.salaryAmount ?? 0)}` : ""}`
            ),
          ].join("\n"),
        }
      : null
  );

  async function load() {
    const res = await fetch("/api/parties");
    const data = await readJsonBody<Party[]>(res);
    if (res.ok && data) setItems(data);
  }

  useEffect(() => {
    load();
  }, []);

  function startEdit(p: Party) {
    setEditingId(p._id);
    setEditDraft({
      name: p.name,
      type: p.type,
      code: p.code ?? "",
      customerCode: p.customerCode ?? "",
      salaryAmount:
        p.type === "staff" ? String(p.salaryAmount ?? 0) : "",
      owned: Boolean(p.owned),
    });
  }

  function cancelEdit() {
    setEditingId(null);
  }

  async function saveEdit(id: string) {
    if (!editDraft.name.trim()) {
      setMsgError(true);
      setMsg("Ad zorunlu");
      return;
    }
    const nameKey = partyNameKey(editDraft.name);
    const clash = items.find(
      (p) => p._id !== id && partyNameKey(p.name) === nameKey
    );
    if (clash) {
      setMsgError(true);
      setMsg(`Bu isimde cari zaten var: ${clash.name}`);
      return;
    }
    if (editDraft.type === "staff" && editDraft.salaryAmount !== "") {
      const salary = Number(editDraft.salaryAmount);
      if (Number.isNaN(salary) || salary < 0) {
        setMsgError(true);
        setMsg("Maaş tutarı 0 veya üzeri olmalı");
        return;
      }
    }

    setBusyId(id);
    const res = await fetch(`/api/parties/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editDraft.name.trim(),
        type: editDraft.type,
        code: editDraft.code.trim(),
        customerCode: editDraft.customerCode.trim(),
        salaryAmount:
          editDraft.type === "staff"
            ? Number(editDraft.salaryAmount || 0)
            : 0,
        owned: editDraft.type === "store" ? editDraft.owned : false,
      }),
    });
    const body = await readJsonBody(res);
    setBusyId(null);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(body, "Güncellenemedi"));
      return;
    }
    setEditingId(null);
    setMsgError(false);
    setMsg("Cari güncellendi");
    load();
  }

  async function removeParty(p: Party) {
    if (
      !window.confirm(
        `"${p.name}" silinsin mi? Listeden kalkar; geçmiş alımlar etkilenmez.`
      )
    ) {
      return;
    }
    setBusyId(p._id);
    const res = await fetch(`/api/parties/${p._id}`, { method: "DELETE" });
    setBusyId(null);
    if (!res.ok) {
      setMsgError(true);
      setMsg("Silinemedi");
      return;
    }
    if (editingId === p._id) setEditingId(null);
    setMsgError(false);
    setMsg("Cari silindi");
    load();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (type === "staff" && salaryAmount !== "") {
      const salary = Number(salaryAmount);
      if (Number.isNaN(salary) || salary < 0) {
        setMsgError(true);
        setMsg("Maaş tutarı 0 veya üzeri olmalı");
        return;
      }
    }

    const nameKey = partyNameKey(name);
    if (!nameKey) {
      setMsgError(true);
      setMsg("Ad zorunlu");
      return;
    }
    const clash = items.find((p) => partyNameKey(p.name) === nameKey);
    if (clash) {
      setMsgError(true);
      setMsg(`Bu isimde cari zaten var: ${clash.name}`);
      return;
    }

    const res = await fetch("/api/parties", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        type,
        code,
        customerCode,
        salaryAmount: type === "staff" ? Number(salaryAmount || 0) : 0,
        owned: type === "store" ? owned : false,
      }),
    });
    const body = await readJsonBody(res);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(body, "Kaydedilemedi"));
      return;
    }
    setName("");
    setCode("");
    setCustomerCode("");
    setSalaryAmount("");
    setOwned(false);
    setMsgError(false);
    setMsg("Cari eklendi");
    load();
  }

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Cari"
          description="Tedarikçi, şube, toptan, şahıs, personel. Aylık maaş sadece tutar girilince eklenir. Eski personel açık borcu Borçlar → Personel."
          actions={
            <button
              type="button"
              className={btnGhost}
              onClick={() => window.print()}
              disabled={items.length === 0}
            >
              Yazdır / PDF
            </button>
          }
        />
      </div>

      <div className="mb-4 hidden print:block">
        <div className="border-b-2 border-[#1d4e89] pb-2">
          <p className="text-[10px] font-medium tracking-[0.14em] text-[#1d4e89]">
            SMYRNI
          </p>
          <h1 className="text-lg leading-tight font-semibold">
            Cari / müşteri listesi
          </h1>
        </div>
        <p className="mt-1 text-sm">
          {new Date().toLocaleDateString("tr-TR")} · {items.length} kayıt
        </p>
      </div>

      {msg ? (
        <p
          className={`mb-3 text-sm print:hidden ${msgError ? "text-red-700" : "text-(--accent)"}`}
        >
          {msg}
        </p>
      ) : null}

      <Panel className="mb-4 print:hidden">
        <h3 className="mb-3 rounded-md bg-[#1d4e89] px-3 py-1.5 text-sm font-semibold text-white">
          {editingId ? "Cari düzenle" : "Yeni cari"}
        </h3>
        <form
          onSubmit={submit}
          className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
        >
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
              onChange={(e) => {
                setType(e.target.value);
                if (e.target.value !== "staff") setSalaryAmount("");
                if (e.target.value !== "store") setOwned(false);
              }}
            >
              {Object.entries(typeLabel).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          {type === "store" ? (
            <Field label="Şube türü">
              <label className="flex h-10.5 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={owned}
                  onChange={(e) => setOwned(e.target.checked)}
                />
                Kendi şube (Smyrni)
              </label>
            </Field>
          ) : null}
          <Field label="AFM (opsiyonel)">
            <input
              className={inputClass}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </Field>
          <Field label="Müşteri kodu (opsiyonel)">
            <input
              className={inputClass}
              value={customerCode}
              onChange={(e) => setCustomerCode(e.target.value)}
            />
          </Field>
          {type === "staff" ? (
            <Field label="Aylık maaş (EUR, eski personelde boş)">
              <input
                className={inputClass}
                type="number"
                step="any"
                min="0"
                value={salaryAmount}
                onChange={(e) => setSalaryAmount(e.target.value)}
                placeholder="0"
              />
            </Field>
          ) : (
            <div className="hidden xl:block" />
          )}
          <div className="flex items-end">
            <button className={btnPrimary} type="submit">
              Ekle
            </button>
          </div>
        </form>
      </Panel>

      <Panel className="overflow-x-auto print:border print:p-2">
        <table className="w-full text-left text-sm">
          <thead className="tone-blue">
            <tr>
              <th className="pb-2">Ad</th>
              <th className="pb-2">Tür</th>
              <th className="pb-2">AFM</th>
              <th className="pb-2">Müşteri kodu</th>
              <th className="pb-2">Maaş</th>
              <th className="pb-2 w-28 print:hidden" />
            </tr>
          </thead>
          <tbody>
            {itemsSorted.map((p) => {
              const isEditing = editingId === p._id;
              const draftType = isEditing ? editDraft.type : p.type;

              return (
                <tr key={p._id} className="border-t border-(--line)">
                  <td className="py-2 align-middle">
                    {isEditing ? (
                      <>
                        <input
                          className={`${inputClass} min-w-28 print:hidden`}
                          value={editDraft.name}
                          onChange={(e) =>
                            setEditDraft((d) => ({
                              ...d,
                              name: e.target.value,
                            }))
                          }
                        />
                        <span className="hidden print:inline">{p.name}</span>
                      </>
                    ) : (
                      p.name
                    )}
                  </td>
                  <td className="py-2 align-middle">
                    {isEditing ? (
                      <>
                        <select
                          className={`${inputClass} print:hidden`}
                          value={editDraft.type}
                          onChange={(e) =>
                            setEditDraft((d) => ({
                              ...d,
                              type: e.target.value,
                              salaryAmount:
                                e.target.value === "staff"
                                  ? d.salaryAmount || "0"
                                  : "",
                            }))
                          }
                        >
                          {Object.entries(typeLabel).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                        {draftType === "store" ? (
                          <label className="mt-1 flex items-center gap-1 text-xs print:hidden">
                            <input
                              type="checkbox"
                              checked={editDraft.owned}
                              onChange={(e) =>
                                setEditDraft((d) => ({
                                  ...d,
                                  owned: e.target.checked,
                                }))
                              }
                            />
                            Kendi şube
                          </label>
                        ) : null}
                        <span className="hidden print:inline">
                          {typeLabel[p.type] ?? p.type}
                          {p.owned ? " (kendi)" : ""}
                        </span>
                      </>
                    ) : (
                      `${typeLabel[p.type] ?? p.type}${
                        p.type === "store" && p.owned ? " (kendi)" : ""
                      }`
                    )}
                  </td>
                  <td className="py-2 align-middle">
                    {isEditing ? (
                      <>
                        <input
                          className={`${inputClass} min-w-20 print:hidden`}
                          value={editDraft.code}
                          onChange={(e) =>
                            setEditDraft((d) => ({
                              ...d,
                              code: e.target.value,
                            }))
                          }
                        />
                        <span className="hidden print:inline">
                          {p.code || "—"}
                        </span>
                      </>
                    ) : (
                      p.code || "—"
                    )}
                  </td>
                  <td className="py-2 align-middle">
                    {isEditing ? (
                      <>
                        <input
                          className={`${inputClass} min-w-20 print:hidden`}
                          value={editDraft.customerCode}
                          onChange={(e) =>
                            setEditDraft((d) => ({
                              ...d,
                              customerCode: e.target.value,
                            }))
                          }
                        />
                        <span className="hidden print:inline">
                          {p.customerCode || "—"}
                        </span>
                      </>
                    ) : (
                      p.customerCode || "—"
                    )}
                  </td>
                  <td className="py-2 align-middle">
                    {isEditing ? (
                      draftType === "staff" ? (
                        <>
                          <input
                            className={`${inputClass} min-w-24 print:hidden`}
                            type="number"
                            step="any"
                            min="0"
                            value={editDraft.salaryAmount}
                            onChange={(e) =>
                              setEditDraft((d) => ({
                                ...d,
                                salaryAmount: e.target.value,
                              }))
                            }
                          />
                          <span className="hidden print:inline">
                            {formatEur(p.salaryAmount ?? 0)}
                          </span>
                        </>
                      ) : (
                        "—"
                      )
                    ) : p.type === "staff" ? (
                      formatEur(p.salaryAmount ?? 0)
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="py-2 align-middle print:hidden">
                    {isEditing ? (
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          className={`${btnPrimary} px-2 py-1 text-xs`}
                          disabled={busyId === p._id}
                          onClick={() => saveEdit(p._id)}
                        >
                          Kaydet
                        </button>
                        <button
                          type="button"
                          className={`${btnGhost} px-2 py-1 text-xs`}
                          disabled={busyId === p._id}
                          onClick={cancelEdit}
                        >
                          İptal
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          className={`${btnGhost} px-2 py-1 text-xs`}
                          disabled={busyId === p._id}
                          onClick={() => startEdit(p)}
                        >
                          Düzenle
                        </button>
                        <button
                          type="button"
                          className={`${btnGhost} px-2 py-1 text-xs text-red-700`}
                          disabled={busyId === p._id}
                          onClick={() => removeParty(p)}
                        >
                          Sil
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {!itemsSorted.length ? (
              <tr>
                <td colSpan={6} className="py-4 text-(--muted)">
                  Henüz cari yok.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
