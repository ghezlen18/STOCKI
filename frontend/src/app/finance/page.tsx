"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpenCheck,
  Building2,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Download,
  PauseCircle,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
} from "lucide-react";
import { api } from "@/lib/api";
import { exportToCsv, printReport } from "@/lib/export";
import { useLanguage } from "@/context/LanguageContext";
import {
  Customer,
  CustomerInvoice,
  DraftAccrual,
  JournalEntry,
  PaymentStatus,
  SupplierInvoice,
} from "@/lib/types";
import { cn, formatCurrency } from "@/lib/utils";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input } from "@/components/ui/primitives";

type FinTab = "ap" | "ar" | "scf" | "accruals";

export default function FinancePage() {
  const { t } = useLanguage();
  const [tab, setTab] = useState<FinTab>("ap");
  const [invoices, setInvoices] = useState<SupplierInvoice[]>([]);
  const [receivables, setReceivables] = useState<CustomerInvoice[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [journal, setJournal] = useState<JournalEntry[]>([]);
  const [accruals, setAccruals] = useState<DraftAccrual[]>([]);
  const [postingAccruals, setPostingAccruals] = useState(false);
  const [accrualMsg, setAccrualMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  // Create AR form state
  const [showArForm, setShowArForm] = useState(false);
  const [arInvNum, setArInvNum] = useState(`FAC-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`);
  const [arCustomerId, setArCustomerId] = useState<string>("");
  const [arDueDate, setArDueDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  });
  const [arSubtotal, setArSubtotal] = useState<string>("850000");
  const [arNotes, setArNotes] = useState<string>("");
  const [arSubmitting, setArSubmitting] = useState(false);
  const [arError, setArError] = useState<string | null>(null);

  const load = async () => {
    const [apList, arList, custList, jourList, accList] = await Promise.all([
      api.listInvoices(),
      api.listReceivables(),
      api.listCustomers(),
      api.listJournalEntries(),
      api.getDraftAccruals().catch(() => [] as DraftAccrual[]),
    ]);
    setInvoices(apList);
    setReceivables(arList);
    setCustomers(custList);
    setJournal(jourList);
    setAccruals(accList);
    if (!arCustomerId && custList.length > 0) {
      setArCustomerId(String(custList[0].id));
    }
  };

  const handlePostAccruals = async (poIds?: number[]) => {
    setPostingAccruals(true);
    setAccrualMsg(null);
    try {
      const res = await api.postDraftAccruals(poIds);
      setAccrualMsg(
        res.posted_count > 0
          ? `Posted ${res.posted_count} balanced SCF 408 accrual entry (${formatCurrency(res.total_accrued_ttc)}) into Algerian SCF Journal.`
          : "All eligible month-end accruals are already posted."
      );
      await load();
    } finally {
      setPostingAccruals(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updatePayment = async (id: number, status: PaymentStatus) => {
    setBusyId(id);
    try {
      const updated = await api.updateInvoicePayment(id, status);
      setInvoices((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
    } finally {
      setBusyId(null);
    }
  };

  const updateArPayment = async (id: number, status: PaymentStatus) => {
    setBusyId(id);
    try {
      const updated = await api.updateReceivablePayment(id, status);
      setReceivables((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateAr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!arCustomerId) return;
    setArSubmitting(true);
    setArError(null);
    try {
      await api.createReceivable({
        invoice_number: arInvNum.trim(),
        customer_id: Number(arCustomerId),
        due_date: arDueDate,
        subtotal_amount: Number(arSubtotal),
        notes: arNotes || undefined,
      });
      setShowArForm(false);
      setArInvNum(`FAC-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`);
      setArNotes("");
      await load();
    } catch (err) {
      setArError(err instanceof Error ? err.message : "Failed to create AR invoice");
    } finally {
      setArSubmitting(false);
    }
  };

  const totalDebit = useMemo(
    () => Number(journal.reduce((acc, j) => acc + j.debit_amount, 0).toFixed(2)),
    [journal]
  );
  const totalCredit = useMemo(
    () => Number(journal.reduce((acc, j) => acc + j.credit_amount, 0).toFixed(2)),
    [journal]
  );
  const isBalanced = Math.abs(totalDebit - totalCredit) < 0.05;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F2942]">{t("finTitle")}</h1>
          <p className="text-sm text-slate-500">{t("finSubtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (tab === "scf") {
                exportToCsv(
                  "mrigla_scf_journal.csv",
                  ["Entry Ref", "Date", "Source", "SCF Account", "Description", "Debit (DA)", "Credit (DA)"],
                  journal.map((j) => [
                    j.entry_ref,
                    j.entry_date,
                    j.source_type,
                    j.scf_account,
                    j.description,
                    j.debit_amount,
                    j.credit_amount,
                  ])
                );
              } else if (tab === "ar") {
                exportToCsv(
                  "customer_receivables.csv",
                  ["Invoice #", "Customer", "Due Date", "Subtotal HT", "TVA 19%", "Total TTC", "Status"],
                  receivables.map((r) => [
                    r.invoice_number,
                    r.customer_name || "",
                    r.due_date,
                    r.subtotal_amount,
                    r.tax_amount,
                    r.total_amount,
                    r.payment_status,
                  ])
                );
              } else {
                exportToCsv(
                  "supplier_invoices.csv",
                  ["Invoice #", "PO #", "Supplier", "SCF", "Due Date", "Subtotal", "Tax", "Total", "3-Way Match", "Payment Status"],
                  invoices.map((i) => [
                    i.invoice_number,
                    i.po_number || "",
                    i.supplier_name || "",
                    i.scf_account_code || "601",
                    i.due_date || "",
                    i.subtotal_amount,
                    i.tax_amount,
                    i.total_amount,
                    i.match_status,
                    i.payment_status,
                  ])
                );
              }
            }}
          >
            <Download className="h-3.5 w-3.5" /> {t("exportCsv")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              printReport(
                t("finTitle"),
                [t("colInvoice"), t("poNumber"), t("colSupplier"), t("total"), t("colThreeWay"), t("colPaymentStatus")],
                invoices.map((i) => [
                  i.invoice_number,
                  i.po_number || "",
                  i.supplier_name || "",
                  formatCurrency(i.total_amount),
                  i.match_status,
                  i.payment_status,
                ])
              )
            }
          >
            <Printer className="h-3.5 w-3.5" /> {t("printPdf")}
          </Button>
          <Button variant="outline" size="sm" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" /> {t("refresh")}
          </Button>
        </div>
      </div>

      {/* Finance Sub-Module Tabs: AP | AR | SCF Journal */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setTab("ap")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all",
            tab === "ap"
              ? "bg-[#0F2942] text-white shadow-sm"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-[#EEF3F8]"
          )}
        >
          <Receipt className={cn("h-4 w-4", tab === "ap" ? "text-[#10B981]" : "text-slate-400")} />
          {t("finTabAp")} ({invoices.length})
        </button>

        <button
          type="button"
          onClick={() => setTab("ar")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all",
            tab === "ar"
              ? "bg-[#0F2942] text-white shadow-sm"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-[#EEF3F8]"
          )}
        >
          <Building2 className={cn("h-4 w-4", tab === "ar" ? "text-[#10B981]" : "text-slate-400")} />
          {t("finTabAr")} ({receivables.length})
        </button>

        <button
          type="button"
          onClick={() => setTab("scf")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all",
            tab === "scf"
              ? "bg-[#0F2942] text-white shadow-sm"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-[#EEF3F8]"
          )}
        >
          <BookOpenCheck className={cn("h-4 w-4", tab === "scf" ? "text-[#10B981]" : "text-slate-400")} />
          {t("finTabScf")} ({journal.length})
        </button>

        <button
          type="button"
          onClick={() => setTab("accruals")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all",
            tab === "accruals"
              ? "bg-[#0F2942] text-white shadow-sm"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-[#EEF3F8]"
          )}
        >
          <CalendarClock className={cn("h-4 w-4", tab === "accruals" ? "text-[#10B981]" : "text-amber-500")} />
          {t("finTabAccruals")} ({accruals.filter((a) => !a.already_posted).length})
        </button>
      </div>

      {/* TAB 1: ACCOUNTS PAYABLE (AP) */}
      {tab === "ap" && (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="text-start px-4 py-3">{t("colInvoice")}</th>
                  <th className="text-start px-4 py-3">{t("colPoSupplier")}</th>
                  <th className="text-end px-4 py-3">{t("colAmounts")}</th>
                  <th className="text-start px-4 py-3">{t("colThreeWay")}</th>
                  <th className="text-start px-4 py-3">{t("colPaymentStatus")}</th>
                  <th className="text-end px-4 py-3">{t("actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#0F2942]">{inv.invoice_number}</span>
                        <span className="rounded bg-[#EEF3F8] px-1.5 py-0.5 text-[10px] font-mono font-bold text-[#0F2942]">
                          SCF {inv.scf_account_code || "601"}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500">{inv.due_date || "—"}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-slate-900">{inv.supplier_name || "Supplier"}</div>
                      <div className="text-xs font-mono text-slate-500">{inv.po_number}</div>
                    </td>
                    <td className="px-4 py-3.5 text-end font-mono">
                      <div className="font-bold text-slate-900">{formatCurrency(inv.total_amount)}</div>
                      <div className="text-[11px] text-slate-500">
                        {formatCurrency(inv.subtotal_amount)} | {formatCurrency(inv.tax_amount)}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge
                        variant={
                          inv.match_status === "MATCHED"
                            ? "success"
                            : inv.match_status === "DISCREPANCY"
                            ? "danger"
                            : "warning"
                        }
                      >
                        {inv.match_status}
                      </Badge>
                      {inv.ocr_document_id && inv.match_status === "DISCREPANCY" && (
                        <div className="mt-1">
                          <Link
                            href={`/ocr-review?docId=${inv.ocr_document_id}`}
                            className="text-xs text-[#059669] font-semibold hover:underline"
                          >
                            {t("resolveHitl")}
                          </Link>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge
                        variant={
                          inv.payment_status === "PAID"
                            ? "success"
                            : inv.payment_status === "APPROVED"
                            ? "info"
                            : inv.payment_status === "ON_HOLD"
                            ? "danger"
                            : "warning"
                        }
                      >
                        {inv.payment_status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3.5 text-end">
                      <div className="flex items-center justify-end gap-1.5">
                        {inv.payment_status !== "APPROVED" && inv.payment_status !== "PAID" && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === inv.id}
                            onClick={() => updatePayment(inv.id, "APPROVED")}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> {t("approveBtn")}
                          </Button>
                        )}
                        {inv.payment_status === "APPROVED" && (
                          <Button
                            size="sm"
                            variant="success"
                            disabled={busyId === inv.id}
                            onClick={() => updatePayment(inv.id, "PAID")}
                          >
                            <CreditCard className="h-3.5 w-3.5" /> {t("markPaidBtn")}
                          </Button>
                        )}
                        {inv.payment_status !== "ON_HOLD" && inv.payment_status !== "PAID" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busyId === inv.id}
                            onClick={() => updatePayment(inv.id, "ON_HOLD")}
                          >
                            <PauseCircle className="h-3.5 w-3.5" /> {t("holdBtn")}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* TAB 2: ACCOUNTS RECEIVABLE (AR) */}
      {tab === "ar" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setShowArForm((v) => !v)}>
              <Plus className="h-4 w-4" /> {t("finNewArBtn")}
            </Button>
          </div>

          {showArForm && (
            <Card className="border-2 border-[#059669]/25">
              <CardHeader>
                <CardTitle>{t("finNewArBtn")}</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateAr} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                  <div>
                    <label className="text-xs font-semibold text-slate-600">{t("colInvoice")}</label>
                    <Input value={arInvNum} onChange={(e) => setArInvNum(e.target.value)} required />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">{t("finCustomer")}</label>
                    <select
                      value={arCustomerId}
                      onChange={(e) => setArCustomerId(e.target.value)}
                      className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                      required
                    >
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">{t("finDueDate")}</label>
                    <Input type="date" value={arDueDate} onChange={(e) => setArDueDate(e.target.value)} required />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">{t("finSubtotalHt")}</label>
                    <Input
                      type="number"
                      min={1}
                      step="0.01"
                      value={arSubtotal}
                      onChange={(e) => setArSubtotal(e.target.value)}
                      required
                    />
                  </div>
                  <div className="md:col-span-3">
                    <label className="text-xs font-semibold text-slate-600">{t("notes")}</label>
                    <Input value={arNotes} onChange={(e) => setArNotes(e.target.value)} placeholder="BL / Livraison client..." />
                  </div>
                  <div className="flex gap-2 justify-end">
                    <Button type="submit" disabled={arSubmitting}>
                      {t("finIssueArBtn")}
                    </Button>
                  </div>
                  {arError && <div className="md:col-span-4 text-xs text-rose-600">{arError}</div>}
                </form>
              </CardContent>
            </Card>
          )}

          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="text-start px-4 py-3">{t("colInvoice")}</th>
                    <th className="text-start px-4 py-3">{t("finCustomer")}</th>
                    <th className="text-end px-4 py-3">{t("colAmounts")}</th>
                    <th className="text-start px-4 py-3">{t("colPaymentStatus")}</th>
                    <th className="text-end px-4 py-3">{t("actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {receivables.map((ar) => (
                    <tr key={ar.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[#0F2942]">{ar.invoice_number}</span>
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-mono font-bold text-emerald-800">
                            SCF {ar.scf_account_code}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500">
                          {t("finDueDate")}: {ar.due_date}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-medium text-slate-900">{ar.customer_name}</td>
                      <td className="px-4 py-3.5 text-end font-mono">
                        <div className="font-bold text-slate-900">{formatCurrency(ar.total_amount)}</div>
                        <div className="text-[11px] text-slate-500">
                          {formatCurrency(ar.subtotal_amount)} | TVA {formatCurrency(ar.tax_amount)}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <Badge variant={ar.payment_status === "PAID" ? "success" : "warning"}>
                          {ar.payment_status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3.5 text-end">
                        {ar.payment_status !== "PAID" && (
                          <Button
                            size="sm"
                            variant="success"
                            disabled={busyId === ar.id}
                            onClick={() => updateArPayment(ar.id, "PAID")}
                          >
                            <CreditCard className="h-3.5 w-3.5" /> {t("markPaidBtn")}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 3: ALGERIAN SCF DOUBLE-ENTRY JOURNAL */}
      {tab === "scf" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Card>
              <CardContent className="p-4">
                <div className="text-xs font-semibold uppercase text-slate-500">{t("finTotalDebit")}</div>
                <div className="mt-1 text-xl font-extrabold font-mono text-[#0F2942]">
                  {formatCurrency(totalDebit)}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs font-semibold uppercase text-slate-500">{t("finTotalCredit")}</div>
                <div className="mt-1 text-xl font-extrabold font-mono text-[#059669]">
                  {formatCurrency(totalCredit)}
                </div>
              </CardContent>
            </Card>
            <Card className={isBalanced ? "border-emerald-200 bg-emerald-50/50" : "border-rose-200 bg-rose-50/50"}>
              <CardContent className="p-4 flex items-center gap-3">
                <CheckCircle2 className={cn("h-6 w-6 shrink-0", isBalanced ? "text-emerald-600" : "text-rose-600")} />
                <div>
                  <div className="text-xs font-bold text-slate-800">{t("finBalanced")}</div>
                  <div className="text-[11px] font-mono text-slate-500">
                    Delta: {formatCurrency(Math.abs(totalDebit - totalCredit))}
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="text-start px-4 py-3">Ref / {t("date")}</th>
                    <th className="text-start px-4 py-3">{t("finScfAccount")}</th>
                    <th className="text-start px-4 py-3">{t("notes")}</th>
                    <th className="text-end px-4 py-3">{t("finDebit")}</th>
                    <th className="text-end px-4 py-3">{t("finCredit")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {journal.map((j) => (
                    <tr key={j.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs">
                        <div className="font-bold text-[#0F2942]">{j.entry_ref}</div>
                        <div className="text-slate-400">{j.entry_date}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 text-xs">{j.scf_account}</div>
                        <Badge variant={j.source_type === "AP_INVOICE" ? "info" : "success"}>
                          {j.source_type}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{j.description}</td>
                      <td className="px-4 py-3 text-end font-mono font-semibold text-[#0F2942]">
                        {j.debit_amount > 0 ? formatCurrency(j.debit_amount) : "—"}
                      </td>
                      <td className="px-4 py-3 text-end font-mono font-semibold text-[#059669]">
                        {j.credit_amount > 0 ? formatCurrency(j.credit_amount) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 4: MONTH-END DRAFT ACCRUALS — ALGERIAN SCF 408 (FACTURES NON PARVENUES / GRNI) */}
      {tab === "accruals" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div>
              <div className="font-bold text-[#0F2942] text-sm">
                Algerian SCF 408 — Factures Non Parvenues (GRNI Month-End Close)
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                Automatically detects goods physically received without a matched supplier invoice and prepares balanced Debit 601/6026 + Debit 44586 (TVA 19%) / Credit 408 entries.
              </div>
            </div>
            <Button
              size="sm"
              variant="success"
              disabled={postingAccruals || accruals.every((a) => a.already_posted)}
              onClick={() => handlePostAccruals()}
              className="shrink-0"
            >
              <CheckCircle2 className="h-4 w-4" />
              {postingAccruals ? "Posting..." : t("postAccrualsBtn")}
            </Button>
          </div>

          {accrualMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
              {accrualMsg}
            </div>
          )}

          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="text-start px-4 py-3">PO / Supplier</th>
                    <th className="text-start px-4 py-3">Debit SCF Expense</th>
                    <th className="text-end px-4 py-3">Unbilled HT</th>
                    <th className="text-end px-4 py-3">TVA 44586 (19%)</th>
                    <th className="text-end px-4 py-3">Credit 408 (TTC)</th>
                    <th className="text-start px-4 py-3">{t("status")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {accruals.map((a) => (
                    <tr key={a.po_id} className="hover:bg-slate-50">
                      <td className="px-4 py-3.5">
                        <div className="font-mono font-bold text-[#0F2942]">{a.po_number}</div>
                        <div className="text-xs text-slate-500">{a.supplier_name}</div>
                      </td>
                      <td className="px-4 py-3.5 text-xs font-medium text-slate-700">
                        {a.scf_expense_account}
                      </td>
                      <td className="px-4 py-3.5 text-end font-mono font-semibold text-[#0F2942]">
                        {formatCurrency(a.accrual_ht)}
                      </td>
                      <td className="px-4 py-3.5 text-end font-mono text-xs text-slate-600">
                        {formatCurrency(a.tva_44586)}
                      </td>
                      <td className="px-4 py-3.5 text-end font-mono font-bold text-[#059669]">
                        {formatCurrency(a.total_408_ttc)}
                      </td>
                      <td className="px-4 py-3.5">
                        {a.already_posted ? (
                          <Badge variant="success">POSTED (408)</Badge>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={postingAccruals}
                            onClick={() => handlePostAccruals([a.po_id])}
                          >
                            Post 408
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {accruals.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400 text-sm">
                        Zero uninvoiced received deliveries — all received goods are fully matched in AP!
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
