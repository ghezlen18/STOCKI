"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, CreditCard, Download, PauseCircle, Printer, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import { exportToCsv, printReport } from "@/lib/export";
import { useLanguage } from "@/context/LanguageContext";
import { PaymentStatus, SupplierInvoice } from "@/lib/types";
import { formatCurrency } from "@/lib/utils";
import { Badge, Button, Card } from "@/components/ui/primitives";

export default function FinancePage() {
  const { t } = useLanguage();
  const [invoices, setInvoices] = useState<SupplierInvoice[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = async () => {
    setInvoices(await api.listInvoices());
  };

  useEffect(() => {
    load();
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {t("finTitle")}
          </h1>
          <p className="text-sm text-slate-500">
            {t("finSubtitle")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              exportToCsv(
                "supplier_invoices.csv",
                ["Invoice #", "PO #", "Supplier", "Due Date", "Subtotal", "Tax", "Total", "3-Way Match", "Payment Status"],
                invoices.map((i) => [
                  i.invoice_number,
                  i.po_number || "",
                  i.supplier_name || "",
                  i.due_date || "",
                  i.subtotal_amount,
                  i.tax_amount,
                  i.total_amount,
                  i.match_status,
                  i.payment_status,
                ])
              )
            }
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
                    <div className="font-mono font-bold text-slate-900">{inv.invoice_number}</div>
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
                          className="text-xs text-blue-600 hover:underline"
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
    </div>
  );
}
