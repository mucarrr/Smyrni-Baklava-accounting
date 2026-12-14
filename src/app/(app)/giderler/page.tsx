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
import {
  formatEur,
  upperTr,
  formatDateTr,
  todayInputValue,
  dateInputToIso,
  toDateInputValue,
  currentMonthInput,
} from "@/lib/utils";
import { grossFromNet, roundMoney, vatAmount } from "@/lib/vat";
import { readJsonBody, jsonErrorMessage } from "@/lib/http";
import { SearchableSelect } from "@/components/ui/SearchableSelect";

const CATEGORIES = [
  "kira",
  "maaş",
  "elektrik",
  "su",
  "doğalgaz",
  "internet",
  "telefon",
  "sigorta",
  "bakım",
  "temizlik",
  "muhasebe",
  "vergi",
  "demirbaş",
  "EXTRA",
  "EFKA",
  "GLYFADA SUBE",
  "diğer",
] as const;

/** Kendi şube gider kategorisi ↔ cari eşlemesi */
const BRANCH_CATEGORY_BY_HINT: { hint: RegExp; category: string }[] = [
  { hint: /gl[iy]fada/i, category: "GLYFADA SUBE" },
];

function branchCategoryForParty(name: string): string | null {
  for (const row of BRANCH_CATEGORY_BY_HINT) {
    if (row.hint.test(name)) return row.category;
  }
  return null;
}

const PRESET = new Set<string>(CATEGORIES);
const NEW_CATEGORY = "__yeni__";

/** Bu kategoriler aylık otomatik eklenmez */
const NO_RECURRING = new Set(["elektrik", "su", "doğalgaz", "maaş"]);

function canRecurringCategory(cat: string) {
  const c = cat.trim();
  if (!c) return false;
  return !NO_RECURRING.has(c.toLowerCase());
}

const METHOD_LABEL: Record<string, string> = {
  cash: "Nakit",
  bank: "Banka",
};

type ExpenseRow = {
  _id: string;
  kind: string;
  category: string;
  description?: string;
  amountNet: number;
  vatRate: number;
  date: string;
  method: string;
  paidAmount?: number;
  isOpening?: boolean;
  recurringKey?: string;
  partyId?: string | { _id?: string; name?: string; type?: string };
  branchPartyId?: string | { _id?: string; name?: string; owned?: boolean };
};

function isStaffSalary(row: {
  recurringKey?: string;
  partyId?: ExpenseRow["partyId"];
}) {
  if ((row.recurringKey || "").startsWith("salary:")) return true;
  const party = row.partyId;
  return Boolean(party && typeof party === "object" && party.type === "staff");
}

type RecurringRow = {
  _id: string;
  category: string;
  description?: string;
  amountNet: number;
  vatRate: number;
  method: string;
  dayOfMonth?: number;
  source?: "template" | "salary";
  salaryCredit?: number;
};

export default function GiderlerPage() {
  const [items, setItems] = useState<ExpenseRow[]>([]);
  const [categorySelect, setCategorySelect] = useState<string>("kira");
  const [customCategory, setCustomCategory] = useState("");
  const [description, setDescription] = useState("");
  const [amountNet, setAmountNet] = useState("");
  const [vatRate, setVatRate] = useState(0.24);
  const [date, setDate] = useState(todayInputValue());
  const [method, setMethod] = useState("bank");
  const [monthlyRecurring, setMonthlyRecurring] = useState(false);
  const [branchPartyId, setBranchPartyId] = useState("");
  const [ownedBranches, setOwnedBranches] = useState<
    { _id: string; name: string }[]
  >([]);
  const [msg, setMsg] = useState("");
  const [msgError, setMsgError] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({
    categorySelect: "kira",
    customCategory: "",
    description: "",
    amountNet: "",
    paidAmount: "",
    vatRate: 0.24,
    date: "",
    method: "bank",
  });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [templates, setTemplates] = useState<RecurringRow[]>([]);
  const [editingTplId, setEditingTplId] = useState<string | null>(null);
  const [tplAmount, setTplAmount] = useState("");

  const [payExpenseId, setPayExpenseId] = useState("");
  const [payDate, setPayDate] = useState(todayInputValue());
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("bank");
  const [payBusy, setPayBusy] = useState(false);

  const [openCategory, setOpenCategory] = useState<string>("elektrik");
  const [openCustomCategory, setOpenCustomCategory] = useState("");
  const [openDate, setOpenDate] = useState(todayInputValue());
  const [openAmount, setOpenAmount] = useState("");
  const [openPaid, setOpenPaid] = useState("");
  const [openPayMethod, setOpenPayMethod] = useState("bank");
  const [openNote, setOpenNote] = useState("");
  const [openBusy, setOpenBusy] = useState(false);

  const category =
    categorySelect === NEW_CATEGORY
      ? customCategory.trim()
      : categorySelect;
  const canRecurring = canRecurringCategory(category);

  const categoryOptions = useMemo(() => {
    const extra = new Set<string>();
    for (const e of items) {
      if (e.category && !PRESET.has(e.category)) extra.add(e.category);
    }
    for (const t of templates) {
      if (t.source === "salary") continue;
      if (t.category && !PRESET.has(t.category)) extra.add(t.category);
    }
    return [...CATEGORIES, ...Array.from(extra).sort((a, b) => a.localeCompare(b, "tr"))];
  }, [items, templates]);

  const categorySelectOptions = useMemo(
    () => [
      ...categoryOptions.map((c) => ({
        value: c,
        label: upperTr(c),
        keywords: c,
      })),
      {
        value: NEW_CATEGORY,
        label: "+ Yeni kategori…",
        keywords: "yeni kategori",
      },
    ],
    [categoryOptions]
  );

  async function load() {
    const res = await fetch("/api/expenses");
    const data = await readJsonBody<ExpenseRow[]>(res);
    if (res.ok && data) setItems(data);
  }

  useEffect(() => {
    fetch("/api/parties?type=store")
      .then((r) => readJsonBody<{ _id: string; name: string; owned?: boolean }[]>(r))
      .then((data) => {
        setOwnedBranches(
          Array.isArray(data) ? data.filter((p) => p.owned) : []
        );
      })
      .catch(() => setOwnedBranches([]));
  }, []);

  const branchOptions = useMemo(
    () => [
      { value: "", label: "— Şirket (ortak)", keywords: "ortak şirket" },
      ...ownedBranches.map((b) => ({
        value: b._id,
        label: b.name,
        keywords: `şube ${b.name}`,
      })),
    ],
    [ownedBranches]
  );

  function onBranchChange(nextId: string) {
    setBranchPartyId(nextId);
    const branch = ownedBranches.find((b) => b._id === nextId);
    if (!branch) return;
    const cat = branchCategoryForParty(branch.name);
    if (cat) {
      setCategorySelect(cat);
      setCustomCategory("");
      if (!canRecurringCategory(cat)) setMonthlyRecurring(false);
    }
  }

  function syncBranchFromCategory(next: string) {
    if (!next || next === NEW_CATEGORY) return;
    const match = BRANCH_CATEGORY_BY_HINT.find((r) => r.category === next);
    if (!match || branchPartyId) return;
    const branch = ownedBranches.find((b) => match.hint.test(b.name));
    if (branch) setBranchPartyId(branch._id);
  }

  async function loadTemplates() {
    const res = await fetch("/api/recurring-expenses");
    const data = await readJsonBody<RecurringRow[]>(res);
    if (res.ok && data) setTemplates(data);
  }

  /** Sayfa açılınca bu ayın sabit + maaş kayıtlarını eksiksiz yap */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await fetch("/api/expenses/apply-recurring", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month: currentMonthInput() }),
      });
      if (cancelled) return;
      await load();
      await loadTemplates();
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const preview = useMemo(() => {
    const net = Number(amountNet);
    if (!(net > 0) || Number.isNaN(net)) return null;
    const vat = vatAmount(net, vatRate);
    return {
      vat,
      gross: grossFromNet(net, vatRate),
    };
  }, [amountNet, vatRate]);

  const monthTotal = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    let gross = 0;
    for (const e of items) {
      if (e.isOpening) continue;
      const d = new Date(e.date);
      if (d.getFullYear() === y && d.getMonth() === m) {
        gross += grossFromNet(e.amountNet, e.vatRate);
      }
    }
    return roundMoney(gross);
  }, [items]);

  const openExpenses = useMemo(
    () =>
      items
        .map((e) => {
          const total = grossFromNet(e.amountNet, e.vatRate);
          const paid = roundMoney(e.paidAmount ?? 0);
          const remaining = roundMoney(total - paid);
          return { ...e, total, paid, remaining };
        })
        .filter((e) => e.remaining > 0.0001)
        .filter(
          (e) => e.isOpening || toDateInputValue(e.date) <= todayInputValue()
        ),
    [items]
  );

  const payOptions = useMemo(() => {
    const expenseOptions = openExpenses.map((e) => ({
      value: e._id,
      label: `${formatDateTr(e.date)} · ${upperTr(e.category)}${
        e.description ? ` · ${e.description}` : ""
      } · kalan ${formatEur(e.remaining)}`,
      keywords: `${e.category} ${e.description ?? ""}`,
    }));
    const openSalaryKeys = new Set(
      openExpenses
        .map((e) => e.recurringKey || "")
        .filter((key) => key.startsWith("salary:"))
    );
    const advanceOptions = templates
      .filter((t) => t.source === "salary" && !openSalaryKeys.has(t._id))
      .map((t) => {
        const credit = t.salaryCredit ?? 0;
        return {
          value: `advance:${t._id.slice("salary:".length)}`,
          label: `${t.category} · avans${
            credit > 0.0001 ? ` · birikmiş ${formatEur(credit)}` : ""
          }`,
          keywords: `${t.category} avans maaş`,
        };
      });
    return [...expenseOptions, ...advanceOptions];
  }, [openExpenses, templates]);

  const openDebtTotal = useMemo(
    () => roundMoney(openExpenses.reduce((s, e) => s + e.remaining, 0)),
    [openExpenses]
  );

  const selectedPay = useMemo(
    () => openExpenses.find((e) => e._id === payExpenseId) ?? null,
    [openExpenses, payExpenseId]
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const net = Number(amountNet);
    if (!(net > 0)) {
      setMsgError(true);
      setMsg("Tutar zorunlu");
      return;
    }
    if (!category) {
      setMsgError(true);
      setMsg("Kategori yazın veya seçin");
      return;
    }
    const wantRecurring = monthlyRecurring && canRecurring;
    const res = await fetch("/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "isletme",
        category,
        description: description.trim(),
        amountNet: net,
        vatRate,
        date: dateInputToIso(date),
        method,
        monthlyRecurring: wantRecurring,
        branchPartyId: branchPartyId || undefined,
      }),
    });
    const data = await readJsonBody<{
      error?: string;
      expense?: ExpenseRow;
      deferredUntilDue?: boolean;
    }>(res);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(data, "Kaydedilemedi"));
      return;
    }
    setDescription("");
    setAmountNet("");
    setDate(todayInputValue());
    setCustomCategory("");
    setBranchPartyId("");
    if (categorySelect === NEW_CATEGORY) {
      setCategorySelect(category);
    }
    setMonthlyRecurring(false);
    setMsgError(false);
    setMsg(
      data?.deferredUntilDue
        ? "Şablon kaydedildi — açık borç seçilen günde eklenecek"
        : wantRecurring
          ? "Gider kaydedildi — sonraki aylarda otomatik eklenecek"
          : "Gider kaydedildi"
    );
    load();
    loadTemplates();
  }

  function startEdit(row: ExpenseRow) {
    const known = PRESET.has(row.category) || categoryOptions.includes(row.category);
    setEditingId(row._id);
    setEditDraft({
      categorySelect: known ? row.category : NEW_CATEGORY,
      customCategory: known ? "" : row.category,
      description: row.description ?? "",
      amountNet: String(row.amountNet),
      paidAmount: String(roundMoney(row.paidAmount ?? 0)),
      vatRate: row.vatRate,
      date: toDateInputValue(row.date),
      method: row.method,
    });
  }

  async function saveEdit(id: string) {
    const net = Number(editDraft.amountNet);
    const paid = Math.max(0, Number(editDraft.paidAmount) || 0);
    const nextCategory =
      editDraft.categorySelect === NEW_CATEGORY
        ? editDraft.customCategory.trim()
        : editDraft.categorySelect;
    if (!(net > 0)) {
      setMsgError(true);
      setMsg("Tutar zorunlu");
      return;
    }
    if (!nextCategory) {
      setMsgError(true);
      setMsg("Kategori yazın veya seçin");
      return;
    }
    const gross = grossFromNet(net, editDraft.vatRate);
    if (paid > gross + 0.0001) {
      setMsgError(true);
      setMsg(
        `Ödenen (${formatEur(paid)}) borçtan (${formatEur(gross)}) büyük olamaz`
      );
      return;
    }
    setBusyId(id);
    const res = await fetch(`/api/expenses/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category: nextCategory,
        description: editDraft.description.trim(),
        amountNet: net,
        vatRate: editDraft.vatRate,
        date: dateInputToIso(editDraft.date),
        method: editDraft.method,
        paidAmount: paid,
      }),
    });
    const json = await readJsonBody(res);
    setBusyId(null);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(json, "Güncellenemedi"));
      return;
    }
    setEditingId(null);
    setMsgError(false);
    setMsg("Gider güncellendi");
    load();
  }

  async function removeExpense(row: ExpenseRow) {
    if (
      !window.confirm(
        row.isOpening
          ? `${row.category} açılış borcu silinsin mi?`
          : `${row.category} gideri silinsin mi?`
      )
    ) {
      return;
    }
    setBusyId(row._id);
    const res = row.isOpening
      ? await fetch(`/api/debts/opening/${row._id}?source=expense`, {
          method: "DELETE",
        })
      : await fetch(`/api/expenses/${row._id}`, { method: "DELETE" });
    setBusyId(null);
    if (!res.ok) {
      setMsgError(true);
      setMsg("Silinemedi");
      return;
    }
    if (editingId === row._id) setEditingId(null);
    setMsgError(false);
    setMsg(row.isOpening ? "Açılış borcu silindi" : "Gider silindi");
    load();
  }

  async function saveTemplateAmount(t: RecurringRow) {
    const net = Number(tplAmount);
    if (!(net > 0) || Number.isNaN(net)) {
      setMsgError(true);
      setMsg("Tutar zorunlu");
      return;
    }
    const res = await fetch(`/api/recurring-expenses/${t._id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amountNet: net }),
    });
    if (!res.ok) {
      setMsgError(true);
      setMsg("Tutar güncellenemedi");
      return;
    }
    setEditingTplId(null);
    setMsgError(false);
    setMsg("Aylık tutar güncellendi. Ödenmemiş kayıtlar da bu tutara çekildi.");
    loadTemplates();
    load();
  }

  async function removeTemplate(t: RecurringRow) {
    if (
      !window.confirm(
        `${t.category} için aylık otomatik ekleme durdurulsun mu?`
      )
    ) {
      return;
    }
    const res = await fetch(`/api/recurring-expenses/${t._id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      setMsgError(true);
      setMsg("Durdurulamadı");
      return;
    }
    setMsgError(false);
    setMsg("Aylık otomatik ekleme kapatıldı");
    loadTemplates();
  }

  async function submitOpening(e: React.FormEvent) {
    e.preventDefault();
    const cat =
      openCategory === NEW_CATEGORY
        ? openCustomCategory.trim()
        : openCategory;
    const amt = Number(openAmount);
    if (!cat) {
      setMsgError(true);
      setMsg("Kategori seç");
      return;
    }
    if (!(amt > 0)) {
      setMsgError(true);
      setMsg("Açılış tutarı zorunlu");
      return;
    }
    const paid = Math.max(0, Number(openPaid) || 0);
    if (paid > amt + 0.0001) {
      setMsgError(true);
      setMsg("Ödeme borçtan büyük olamaz");
      return;
    }
    setOpenBusy(true);
    const res = await fetch("/api/debts/opening", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "expense",
        date: dateInputToIso(openDate),
        amount: amt,
        category: cat,
        note: openNote.trim() || undefined,
        paidAmount: paid > 0 ? paid : undefined,
        paymentMethod: paid > 0 ? openPayMethod : undefined,
      }),
    });
    const data = await readJsonBody(res);
    setOpenBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(data, "Açılış kaydedilemedi"));
      return;
    }
    setOpenAmount("");
    setOpenPaid("");
    setOpenNote("");
    setOpenCustomCategory("");
    setMsgError(false);
    setMsg(`Açılış gider borcu kaydedildi — ${cat} · ${formatEur(amt)}`);
    load();
  }

  async function submitPayment(e: React.FormEvent) {
    e.preventDefault();
    const advancePartyId = payExpenseId.startsWith("advance:")
      ? payExpenseId.slice("advance:".length)
      : "";
    if (!payExpenseId || (!advancePartyId && !selectedPay)) {
      setMsgError(true);
      setMsg("Ödeme için gider seç");
      return;
    }
    const amount = Number(payAmount);
    if (!(amount > 0)) {
      setMsgError(true);
      setMsg("Ödeme tutarı zorunlu");
      return;
    }
    const isSalary = selectedPay ? isStaffSalary(selectedPay) : false;
    if (selectedPay && !isSalary && amount > selectedPay.remaining + 0.0001) {
      setMsgError(true);
      setMsg(
        `Kalan borçtan fazla olamaz (${formatEur(selectedPay.remaining)})`
      );
      return;
    }
    setPayBusy(true);
    const res = await fetch(
      advancePartyId
        ? `/api/parties/${advancePartyId}/salary-advance`
        : `/api/expenses/${payExpenseId}/payments`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          date: dateInputToIso(payDate),
          method: payMethod,
        }),
      }
    );
    const data = await readJsonBody<{
      error?: string;
      expense?: ExpenseRow;
      excess?: number;
    }>(res);
    setPayBusy(false);
    if (!res.ok) {
      setMsgError(true);
      setMsg(jsonErrorMessage(data, "Ödeme kaydedilemedi"));
      return;
    }
    setMsgError(false);
    const excess = roundMoney(data?.excess ?? 0);
    setMsg(
      excess > 0.0001
        ? `Ödeme kaydedildi. ${formatEur(excess)} sonraki ayın maaşından düşecek.`
        : "Ödeme kaydedildi"
    );
    setPayAmount("");
    setPayDate(todayInputValue());
    setPayMethod("bank");
    if (advancePartyId) setPayExpenseId("");
    const updated = data?.expense;
    if (updated) {
      const total = grossFromNet(updated.amountNet, updated.vatRate);
      const rem = roundMoney(total - (updated.paidAmount ?? 0));
      if (rem <= 0.0001) setPayExpenseId("");
    }
    load();
    if (advancePartyId) loadTemplates();
  }

  return (
    <div>
      <PageHeader
        title="Sabit giderler"
        description="Gider = borç. Geçmiş açık borçlar için açılış bakiyesi; ödeme tarih + tutar ile. Kira için ‘her ay otomatik’ işaretlenebilir."
        actions={
          <div className="text-right text-sm">
            <div className="text-(--muted)">Açık gider borcu</div>
            <div className="font-medium">{formatEur(openDebtTotal)}</div>
            <div className="mt-1 text-xs text-(--muted)">
              Bu ay brüt {formatEur(monthTotal)}
            </div>
          </div>
        }
      />
      {msg ? (
        <p
          className={`mb-3 text-sm ${msgError ? "text-red-700" : "text-(--accent)"}`}
        >
          {msg}
        </p>
      ) : null}

      <Panel className="mb-4">
        <h3 className="mb-3 rounded-md bg-[#6b3a4e] px-3 py-1.5 text-sm font-semibold text-white">
          Gider girişi
        </h3>
        <form
          onSubmit={submit}
          className="grid gap-3 md:grid-cols-2 lg:grid-cols-3"
        >
          <Field label="Kategori">
            <SearchableSelect
              value={categorySelect}
              onChange={(next) => {
                setCategorySelect(next);
                // Arama sırasında value geçici boşalır — checkbox’a dokunma
                if (!next) return;
                if (next !== NEW_CATEGORY) {
                  setCustomCategory("");
                  if (!canRecurringCategory(next)) setMonthlyRecurring(false);
                  syncBranchFromCategory(next);
                } else {
                  setMonthlyRecurring(false);
                }
              }}
              options={categorySelectOptions}
              placeholder="Harf yaz, kategori süzülür"
              emptyText="Eşleşen kategori yok"
              required
            />
          </Field>
          {categorySelect === NEW_CATEGORY ? (
            <Field label="Yeni kategori adı">
              <input
                className={inputClass}
                value={customCategory}
                onChange={(e) => {
                  const next = upperTr(e.target.value);
                  setCustomCategory(next);
                  if (!canRecurringCategory(next)) {
                    setMonthlyRecurring(false);
                  }
                }}
                placeholder="örn. reklam"
                required
              />
            </Field>
          ) : null}
          <Field label="Tarih">
            <input
              className={inputClass}
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </Field>
          <Field label="Ödeme">
            <select
              className={inputClass}
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              <option value="cash">Nakit</option>
              <option value="bank">Banka</option>
            </select>
          </Field>
          <Field label="Tutar net (EUR)">
            <input
              className={inputClass}
              type="number"
              step="any"
              min="0"
              value={amountNet}
              onChange={(e) => setAmountNet(e.target.value)}
              required
            />
          </Field>
          <Field label="KDV">
            <select
              className={inputClass}
              value={vatRate}
              onChange={(e) => setVatRate(Number(e.target.value))}
            >
              <option value={0.24}>%24</option>
              <option value={0.13}>%13</option>
              <option value={0}>%0</option>
            </select>
          </Field>
          <Field label="Açıklama">
            <input
              className={inputClass}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="örn. Dükkan kirası"
            />
          </Field>
          {ownedBranches.length ? (
            <Field label="Şube (kendi)">
              <SearchableSelect
                value={branchPartyId}
                onChange={onBranchChange}
                options={branchOptions}
                placeholder="Ortak / şube"
              />
            </Field>
          ) : null}

          <label
            className={`md:col-span-2 lg:col-span-3 flex items-start gap-2 rounded border border-(--line) bg-(--bg) px-3 py-2 text-sm ${canRecurring ? "" : "opacity-60"}`}
          >
            <input
              type="checkbox"
              className="mt-0.5"
              checked={monthlyRecurring && canRecurring}
              disabled={!canRecurring}
              onChange={(e) => setMonthlyRecurring(e.target.checked)}
            />
            <span>
              <span className="font-medium">Her ay otomatik eklensin</span>
              <span className="mt-0.5 block text-(--muted)">
                {canRecurring
                  ? "Seçtiğin gün her ay yazılır. Açık borç o günden önce eklenmez. Ay daha kısaysa ayın son günü."
                  : "Elektrik, su ve doğalgaz elle girilir. Personel maaşı cari kaydından, her isim ayrı satır olarak eklenir."}
              </span>
            </span>
          </label>

          {preview ? (
            <div className="md:col-span-2 lg:col-span-3 rounded border border-(--line) bg-(--bg) px-3 py-2 text-sm">
              <span className="text-(--muted)">KDV: </span>
              {formatEur(preview.vat)}
              <span className="mx-3 text-(--muted)">·</span>
              <span className="text-(--muted)">Brüt: </span>
              <span className="font-medium">{formatEur(preview.gross)}</span>
            </div>
          ) : null}

          <div className="flex items-end">
            <button className={btnPrimary} type="submit">
              Kaydet
            </button>
          </div>
        </form>
      </Panel>

      <Panel className="mb-4">
        <h3 className="mb-1 rounded-md bg-[#1d4e89] px-3 py-1.5 text-sm font-semibold text-white">
          Ödeme
        </h3>
        <p className="mb-3 text-sm text-(--muted)">
          Açık gider borcuna tarih, tutar ve ödeme yöntemi gir. Maaş borcu
          yokken personel avansı da buradan; sonraki maaştan düşer.
        </p>
        {payOptions.length ? (
          <form
            onSubmit={submitPayment}
            className="grid gap-3 md:grid-cols-2 lg:grid-cols-5"
          >
            <Field label="Gider">
              <SearchableSelect
                value={payExpenseId}
                onChange={(id) => {
                  setPayExpenseId(id);
                  if (id.startsWith("advance:")) {
                    setPayAmount("");
                    setPayMethod("bank");
                    return;
                  }
                  const row = openExpenses.find((x) => x._id === id);
                  setPayAmount(row ? String(row.remaining) : "");
                  if (row?.method) setPayMethod(row.method);
                }}
                options={payOptions}
                placeholder="Harf yaz, gider süzülür"
                emptyText="Eşleşen gider yok"
                required
              />
            </Field>
            <Field label="Ödeme tarihi">
              <input
                className={inputClass}
                type="date"
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                required
              />
            </Field>
            <Field
              label={
                payExpenseId.startsWith("advance:")
                  ? "Tutar (avans, sonraki maaştan düşer)"
                  : selectedPay
                    ? isStaffSalary(selectedPay)
                      ? `Tutar (kalan ${formatEur(selectedPay.remaining)}, fazlası sonraki maaşa)`
                      : `Tutar (kalan ${formatEur(selectedPay.remaining)})`
                    : "Tutar"
              }
            >
              <input
                className={inputClass}
                type="number"
                step="any"
                min="0"
                max={
                  selectedPay && !isStaffSalary(selectedPay)
                    ? selectedPay.remaining
                    : undefined
                }
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                required
              />
            </Field>
            <Field label="Ödeme yöntemi">
              <select
                className={inputClass}
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
              >
                <option value="bank">Banka</option>
                <option value="cash">Nakit</option>
              </select>
            </Field>
            <div className="flex items-end">
              <button
                className={btnPrimary}
                type="submit"
                disabled={payBusy || !payExpenseId}
              >
                Ödemeyi kaydet
              </button>
            </div>
          </form>
        ) : (
          <p className="text-sm text-(--muted)">Açık gider borcu yok.</p>
        )}
      </Panel>

      {templates.length ? (
        <Panel className="mb-4 overflow-x-auto">
          <h3 className="mb-1 rounded-md bg-[#6b3a4e] px-3 py-1.5 text-sm font-semibold text-white">
            Aylık otomatik eklenen sabitler
          </h3>
          <p className="mb-2 text-xs text-(--muted)">
            Gün, gider girerken seçilen tarih. Açık borç o günde eklenir.
            Personel maaşı ayın son günü; kasaya ödeme kaydedilince düşer.
          </p>
          <table className="w-full text-left text-sm">
            <thead className="tone-rose">
              <tr>
                <th className="pb-2 font-medium">Kategori</th>
                <th className="pb-2 font-medium">Gün</th>
                <th className="pb-2 font-medium">Açıklama</th>
                <th className="pb-2 font-medium">Net</th>
                <th className="pb-2 font-medium">KDV</th>
                <th className="pb-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {templates.map((t) => (
                <tr key={t._id} className="border-t border-(--line)">
                  <td className="py-2">{upperTr(t.category)}</td>
                  <td className="py-2">
                    {t.source === "salary"
                      ? "son gün"
                      : t.dayOfMonth
                        ? String(t.dayOfMonth)
                        : "1"}
                  </td>
                  <td className="py-2">{t.description || "—"}</td>
                  <td className="py-2">
                    {editingTplId === t._id ? (
                      <input
                        className={`${inputClass} w-28`}
                        type="number"
                        step="any"
                        min="0"
                        value={tplAmount}
                        onChange={(e) => setTplAmount(e.target.value)}
                      />
                    ) : (
                      formatEur(t.amountNet)
                    )}
                  </td>
                  <td className="py-2">%{Math.round(t.vatRate * 100)}</td>
                  <td className="py-2">
                    {t.source === "salary" ? (
                      <span className="text-xs text-(--muted)">Cari</span>
                    ) : editingTplId === t._id ? (
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          className={`${btnPrimary} px-2 py-1 text-xs`}
                          onClick={() => saveTemplateAmount(t)}
                        >
                          Kaydet
                        </button>
                        <button
                          type="button"
                          className={`${btnGhost} px-2 py-1 text-xs`}
                          onClick={() => setEditingTplId(null)}
                        >
                          İptal
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          className={`${btnGhost} px-2 py-1 text-xs`}
                          onClick={() => {
                            setEditingTplId(t._id);
                            setTplAmount(String(t.amountNet));
                          }}
                        >
                          Düzenle
                        </button>
                        <button
                          type="button"
                          className={`${btnGhost} px-2 py-1 text-xs text-red-700`}
                          onClick={() => removeTemplate(t)}
                        >
                          Durdur
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : null}

      <Panel className="overflow-x-auto">
        <h3 className="mb-2 rounded-md bg-[#6b3a4e] px-3 py-1.5 text-sm font-semibold text-white">
          Gider listesi (borç)
        </h3>
        <table className="w-full min-w-160 text-left text-sm">
          <thead className="tone-rose">
            <tr>
              <th className="pb-2 font-medium">Tarih</th>
              <th className="pb-2 font-medium">Kategori</th>
              <th className="pb-2 font-medium">Açıklama</th>
              <th className="pb-2 font-medium">Borç</th>
              <th className="pb-2 font-medium">Ödenen</th>
              <th className="pb-2 font-medium">Kalan</th>
              <th className="pb-2 font-medium">Ödeme</th>
              <th className="pb-2 w-28" />
            </tr>
          </thead>
          <tbody>
            {items.map((row) => {
              const isEditing = editingId === row._id;
              const net = isEditing
                ? Number(editDraft.amountNet) || 0
                : row.amountNet;
              const rate = isEditing ? editDraft.vatRate : row.vatRate;
              const total = grossFromNet(net, rate);
              const paid = isEditing
                ? roundMoney(Number(editDraft.paidAmount) || 0)
                : roundMoney(row.paidAmount ?? 0);
              const remaining = roundMoney(total - paid);

              return (
                <tr key={row._id} className="border-t border-(--line)">
                  <td className="py-2 align-middle">
                    {isEditing ? (
                      <input
                        className={`${inputClass} min-w-28`}
                        type="date"
                        value={editDraft.date}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            date: e.target.value,
                          }))
                        }
                      />
                    ) : (
                      formatDateTr(row.date)
                    )}
                  </td>
                  <td className="py-2 align-middle">
                    {isEditing ? (
                      <div className="flex min-w-40 flex-col gap-1">
                        <select
                          className={inputClass}
                          value={editDraft.categorySelect}
                          onChange={(e) =>
                            setEditDraft((d) => ({
                              ...d,
                              categorySelect: e.target.value,
                              customCategory:
                                e.target.value === NEW_CATEGORY
                                  ? d.customCategory
                                  : "",
                            }))
                          }
                        >
                          {categoryOptions.map((c) => (
                            <option key={c} value={c}>
                              {upperTr(c)}
                            </option>
                          ))}
                          <option value={NEW_CATEGORY}>+ Yeni kategori…</option>
                        </select>
                        {editDraft.categorySelect === NEW_CATEGORY ? (
                          <input
                            className={inputClass}
                            value={editDraft.customCategory}
                            onChange={(e) =>
                              setEditDraft((d) => ({
                                ...d,
                                customCategory: upperTr(e.target.value),
                              }))
                            }
                            placeholder="Kategori adı"
                          />
                        ) : null}
                      </div>
                    ) : (
                      <>
                        {upperTr(row.category)}
                        {row.isOpening ? (
                          <span className="ml-1 text-xs text-(--muted)">
                            (açılış)
                          </span>
                        ) : null}
                      </>
                    )}
                  </td>
                  <td className="py-2 align-middle">
                    {isEditing ? (
                      <input
                        className={`${inputClass} min-w-28`}
                        value={editDraft.description}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            description: e.target.value,
                          }))
                        }
                      />
                    ) : (
                      row.description || "—"
                    )}
                  </td>
                  <td className="py-2 align-middle">
                    {isEditing ? (
                      <input
                        className={`${inputClass} min-w-24`}
                        type="number"
                        step="any"
                        min="0"
                        value={editDraft.amountNet}
                        title="Net tutar"
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            amountNet: e.target.value,
                          }))
                        }
                      />
                    ) : (
                      formatEur(total)
                    )}
                  </td>
                  <td className="py-2 align-middle">
                    {isEditing ? (
                      <input
                        className={`${inputClass} min-w-24`}
                        type="number"
                        step="any"
                        min="0"
                        value={editDraft.paidAmount}
                        title="Ödenen (brüt)"
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            paidAmount: e.target.value,
                          }))
                        }
                      />
                    ) : (
                      formatEur(paid)
                    )}
                  </td>
                  <td className="py-2 align-middle font-medium">
                    {formatEur(remaining)}
                  </td>
                  <td className="py-2 align-middle">
                    {isEditing ? (
                      <select
                        className={inputClass}
                        value={editDraft.method}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            method: e.target.value,
                          }))
                        }
                      >
                        <option value="cash">Nakit</option>
                        <option value="bank">Banka</option>
                      </select>
                    ) : (
                      METHOD_LABEL[row.method] ?? row.method
                    )}
                  </td>
                  <td className="py-2 align-middle">
                    {isEditing ? (
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          className={`${btnPrimary} px-2 py-1 text-xs`}
                          disabled={busyId === row._id}
                          onClick={() => saveEdit(row._id)}
                        >
                          Kaydet
                        </button>
                        <button
                          type="button"
                          className={`${btnGhost} px-2 py-1 text-xs`}
                          disabled={busyId === row._id}
                          onClick={() => setEditingId(null)}
                        >
                          İptal
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {remaining > 0.0001 ? (
                          <button
                            type="button"
                            className={`${btnGhost} px-2 py-1 text-xs`}
                            onClick={() => {
                              setPayExpenseId(row._id);
                              setPayAmount("");
                            }}
                          >
                            Öde
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className={`${btnGhost} px-2 py-1 text-xs`}
                          disabled={busyId === row._id || Boolean(row.isOpening)}
                          onClick={() => startEdit(row)}
                          title={
                            row.isOpening
                              ? "Açılış borcu Borçlar’dan düzenlenir"
                              : undefined
                          }
                        >
                          Düzenle
                        </button>
                        <button
                          type="button"
                          className={`${btnGhost} px-2 py-1 text-xs text-red-700`}
                          disabled={busyId === row._id}
                          onClick={() => removeExpense(row)}
                        >
                          Sil
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {!items.length ? (
              <tr>
                <td colSpan={8} className="py-4 text-(--muted)">
                  Henüz gider yok.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Panel>

      <Panel className="mt-4">
        <h3 className="mb-1 rounded-md bg-[#9a6412] px-3 py-1.5 text-sm font-semibold text-white">
          Açılış bakiyesi (geçmiş borç)
        </h3>
        <p className="mb-3 text-sm text-(--muted)">
          Elektrik, kira vb. sisteme geçmeden önceki açık borçlar. Kar-zarara
          yazılmaz; borç ve ödemeye girer.
        </p>
        <form
          onSubmit={submitOpening}
          className="grid gap-3 md:grid-cols-2 lg:grid-cols-3"
        >
          <Field label="Kategori">
            <select
              className={inputClass}
              value={openCategory}
              onChange={(e) => {
                setOpenCategory(e.target.value);
                if (e.target.value !== NEW_CATEGORY) setOpenCustomCategory("");
              }}
              required
            >
              {categoryOptions
                .filter((c) => c.toLowerCase() !== "maaş")
                .map((c) => (
                  <option key={c} value={c}>
                    {upperTr(c)}
                  </option>
                ))}
              <option value={NEW_CATEGORY}>+ Yeni kategori…</option>
            </select>
          </Field>
          {openCategory === NEW_CATEGORY ? (
            <Field label="Yeni kategori adı">
              <input
                className={inputClass}
                value={openCustomCategory}
                onChange={(e) => setOpenCustomCategory(upperTr(e.target.value))}
                placeholder="örn. reklam"
                required
              />
            </Field>
          ) : null}
          <Field label="Tarih">
            <input
              className={inputClass}
              type="date"
              value={openDate}
              onChange={(e) => setOpenDate(e.target.value)}
              required
            />
          </Field>
          <Field label="Borç tutarı (EUR)">
            <input
              className={inputClass}
              type="number"
              step="any"
              min="0"
              value={openAmount}
              onChange={(e) => setOpenAmount(e.target.value)}
              required
            />
          </Field>
          <Field label="Peşin ödeme (opsiyonel)">
            <input
              className={inputClass}
              type="number"
              step="any"
              min="0"
              value={openPaid}
              onChange={(e) => setOpenPaid(e.target.value)}
              placeholder="0"
            />
          </Field>
          <Field label="Ödeme yöntemi">
            <select
              className={inputClass}
              value={openPayMethod}
              onChange={(e) => setOpenPayMethod(e.target.value)}
              disabled={!(Number(openPaid) > 0)}
            >
              <option value="cash">Nakit</option>
              <option value="bank">Banka</option>
            </select>
          </Field>
          <Field label="Not">
            <input
              className={inputClass}
              value={openNote}
              onChange={(e) => setOpenNote(e.target.value)}
              placeholder="Açılış borcu"
            />
          </Field>
          <div className="flex items-end lg:col-span-3">
            <button className={btnPrimary} type="submit" disabled={openBusy}>
              {openBusy ? "Kaydediliyor…" : "Açılış borcunu kaydet"}
            </button>
          </div>
        </form>
      </Panel>
    </div>
  );
}
