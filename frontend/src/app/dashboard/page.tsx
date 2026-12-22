"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  Package,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { api, DOC_TYPE_LABELS } from "@/lib/api";
import { DashboardSummary } from "@/lib/types";
import { formatCurrency } from "@/lib/utils";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/primitives";

export default function DashboardPage() {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const summary = await api.getDashboard();
      setData(summary);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (loading && !data) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-8 w-64 bg-slate-200 rounded-lg" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white rounded-xl border border-slate-200" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card className="border-rose-200 bg-rose-50">
        <CardContent className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-semibold text-rose-900">Backend API unreachable</h2>
            <p className="text-sm text-rose-700 mt-1">
              {error || "Ensure FastAPI is running on http://localhost:8000."}
            </p>
          </div>
          <Button variant="outline" onClick={load}>
            <RefreshCw className="h-4 w-4" /> Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Executive ERP Dashboard
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Real-time OCR procurement telemetry, quality quarantine alerts &amp; FEFO inventory health.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Link href="/dock-upload">
            <Button size="sm">
              <Camera className="h-3.5 w-3.5" /> Dock / Lab Upload
            </Button>
          </Link>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Pending Purchase Orders
              </span>
              <div className="h-8 w-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                <FileText className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-bold text-slate-900">{data.pending_pos}</span>
              <span className="text-xs text-slate-500">of {data.total_pos} total</span>
            </div>
            <Link href="/procurement" className="mt-3 inline-flex items-center text-xs font-medium text-blue-600 hover:underline">
              View PO Pipeline <ArrowRight className="ml-1 h-3 w-3" />
            </Link>
          </CardContent>
        </Card>

        <Card className={data.blocked_batches > 0 ? "border-rose-200 bg-rose-50/30" : ""}>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Blocked Zone Batches
              </span>
              <div className="h-8 w-8 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center">
                <ShieldAlert className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-bold text-rose-700">{data.blocked_batches}</span>
              <span className="text-xs text-slate-500">quarantined lots</span>
            </div>
            <Link href="/inventory?tab=BLOCKING_ZONE" className="mt-3 inline-flex items-center text-xs font-medium text-rose-700 hover:underline">
              Inspect Quarantine <ArrowRight className="ml-1 h-3 w-3" />
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                OCR Automation Rate
              </span>
              <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <Sparkles className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-bold text-slate-900">{data.ocr_automation_rate}%</span>
              <span className="text-xs text-slate-500">avg conf {data.avg_ocr_confidence}%</span>
            </div>
            <Link href="/ocr-review" className="mt-3 inline-flex items-center text-xs font-medium text-amber-700 hover:underline">
              {data.ocr_needs_review} awaiting HITL review <ArrowRight className="ml-1 h-3 w-3" />
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Conforming Stock Value
              </span>
              <div className="h-8 w-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <TrendingUp className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900">
                {formatCurrency(data.total_inventory_value)}
              </span>
            </div>
            <div className="mt-3 flex items-center gap-3 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3 text-amber-600" /> {data.expiring_soon_batches} FEFO &lt;30d
              </span>
              <span>•</span>
              <span>{data.invoices_pending_approval} AP pending</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Split Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent OCR Ingestion Feed */}
        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent OCR Document Pipeline</CardTitle>
              <CardDescription>
                Live extraction results evaluated by 3-Way Match &amp; Quality Gate rules.
              </CardDescription>
            </div>
            <Link href="/ocr-review">
              <Button variant="outline" size="sm">
                <ClipboardCheck className="h-3.5 w-3.5" /> Open HITL Queue
              </Button>
            </Link>
          </CardHeader>
          <CardContent>
            <div className="divide-y divide-slate-100">
              {data.recent_documents.map((doc) => {
                const badgeVariant =
                  doc.status === "APPROVED"
                    ? "success"
                    : doc.status === "NEEDS_REVIEW"
                    ? "warning"
                    : doc.status === "REJECTED"
                    ? "danger"
                    : "info";

                return (
                  <div
                    key={doc.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-slate-900 truncate">
                          {doc.extracted_json?.document_number || doc.original_filename}
                        </span>
                        <Badge variant="neutral">{DOC_TYPE_LABELS[doc.doc_type]}</Badge>
                        {doc.po_number && (
                          <span className="text-xs font-mono text-slate-500">{doc.po_number}</span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {doc.rule_evaluation_json?.actions_taken?.[0] ||
                          doc.rule_evaluation_json?.routing_decision ||
                          "Processed"}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs font-mono text-slate-600">
                        {Math.round(doc.confidence_score * 100)}% conf
                      </span>
                      <Badge variant={badgeVariant}>{doc.status.replace("_", " ")}</Badge>
                      <Link
                        href={`/ocr-review?docId=${doc.id}`}
                        className="text-xs font-semibold text-blue-600 hover:underline"
                      >
                        Inspect
                      </Link>
                    </div>
                  </div>
                );
              })}
              {data.recent_documents.length === 0 && (
                <p className="py-6 text-sm text-center text-slate-500">
                  No documents processed yet. Upload a scan from the Dock screen.
                </p>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Blocking Zone Alerts */}
        <Card className="lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-rose-600" />
                Blocking Zone Alerts
              </CardTitle>
              <CardDescription>
                Non-conforming lots auto-quarantined by the Quality Gate.
              </CardDescription>
            </div>
            <Link href="/inventory">
              <Button variant="ghost" size="sm">
                Manage
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.blocked_batch_alerts.map((batch) => (
              <div
                key={batch.id}
                className="rounded-lg border border-rose-200 bg-rose-50/70 p-3.5 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-rose-900">
                    {batch.lot_number}
                  </span>
                  <Badge variant="danger">BLOCKED</Badge>
                </div>
                <div className="text-sm font-semibold text-slate-900">
                  {batch.item?.name || `Item #${batch.item_id}`}
                </div>
                <div className="text-xs text-rose-800">{batch.block_reason}</div>
                <div className="pt-1 flex items-center justify-between text-xs text-slate-600">
                  <span>
                    Qty: <strong>{batch.quantity} {batch.item?.unit_of_measure}</strong>
                  </span>
                  <Link
                    href="/inventory?tab=BLOCKING_ZONE"
                    className="font-semibold text-rose-700 hover:underline"
                  >
                    Release / Recycle / Destroy →
                  </Link>
                </div>
              </div>
            ))}
            {data.blocked_batch_alerts.length === 0 && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-5 text-center">
                <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
                <p className="mt-2 text-sm font-semibold text-emerald-900">
                  Zero Batches in Quarantine
                </p>
                <p className="text-xs text-emerald-700 mt-0.5">
                  All active stock lots meet quality specifications.
                </p>
              </div>
            )}

            {/* Finance Quick Snapshot */}
            <div className="pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Finance 3-Way Match Status</span>
                <Link href="/finance" className="text-blue-600 font-semibold hover:underline">
                  AP Queue →
                </Link>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-emerald-50 border border-emerald-100 p-2.5 text-center">
                  <div className="text-lg font-bold text-emerald-700">{data.invoices_matched}</div>
                  <div className="text-[11px] font-medium text-emerald-800">Matched Invoices</div>
                </div>
                <div className="rounded-lg bg-amber-50 border border-amber-100 p-2.5 text-center">
                  <div className="text-lg font-bold text-amber-700">{data.invoices_discrepancy}</div>
                  <div className="text-[11px] font-medium text-amber-800">Discrepancies Held</div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
