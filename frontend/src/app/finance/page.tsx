"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, CreditCard, Download, PauseCircle, Printer, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import { exportToCsv, printReport } from "@/lib/export";
import { PaymentStatus, SupplierInvoice } from "@/lib/types";
import { formatCurrency } from "@/lib/utils";
import { Badge, Button, Card } from "@/components/ui/primitives";

export default function FinancePage() {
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
            Finance &amp; Accounting Approval Queue
          </h1>
          <p className="text-sm text-slate-500">
            Automated 3-way matched supplier invoices ready for disbursement or held for discrepancy resolution.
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
            <Download className="h-3.5 w-3.5" /> CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              printReport(
                "Finance Accounts Payable Queue",
                ["Invoice #", "PO #", "Supplier", "Total", "3-Way Match", "Payment"],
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
            <Printer className="h-3.5 w-3.5" /> Print PDF
          </Button>
          <Button variant="outline" size="sm" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
      </div>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="text-left px-4 py-3">Invoice</th>
                <th className="text-left px-4 py-3">PO &amp; Supplier</th>
                <th className="text-right px-4 py-3">Subtotal / Tax / Total</th>
                <th className="text-left px-4 py-3">3-Way Match</th>
                <th className="text-left px-4 py-3">Payment Status</th>
                <th className="text-right px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3.5">
                    <div className="font-mono font-bold text-slate-900">{inv.invoice_number}</div>
                    <div className="text-xs text-slate-500">Due: {inv.due_date || "—"}</div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="font-medium text-slate-900">{inv.supplier_name || "Supplier"}</div>
                    <div className="text-xs font-mono text-slate-500">{inv.po_number}</div>
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono">
                    <div className="font-bold text-slate-900">{formatCurrency(inv.total_amount)}</div>
                    <div className="text-[11px] text-slate-500">
                      Sub: {formatCurrency(inv.subtotal_amount)} | Tax: {formatCurrency(inv.tax_amount)}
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
                          Resolve in HITL →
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
                  <td className="px-4 py-3.5 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      {inv.payment_status !== "APPROVED" && inv.payment_status !== "PAID" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === inv.id}
                          onClick={() => updatePayment(inv.id, "APPROVED")}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                        </Button>
                      )}
                      {inv.payment_status === "APPROVED" && (
                        <Button
                          size="sm"
                          variant="success"
                          disabled={busyId === inv.id}
                          onClick={() => updatePayment(inv.id, "PAID")}
                        >
                          <CreditCard className="h-3.5 w-3.5" /> Mark Paid
                        </Button>
                      )}
                      {inv.payment_status !== "ON_HOLD" && inv.payment_status !== "PAID" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyId === inv.id}
                          onClick={() => updatePayment(inv.id, "ON_HOLD")}
                        >
                          <PauseCircle className="h-3.5 w-3.5" /> Hold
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
