"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileText,
  Printer,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Warehouse,
} from "lucide-react";
import { api, DOC_TYPE_LABELS } from "@/lib/api";
import { exportToCsv, printReport } from "@/lib/export";
import { useLanguage } from "@/context/LanguageContext";
import { MriglaLogo } from "@/components/MriglaLogo";
import { AnalyticsSummary, DashboardSummary, OCRDocType } from "@/lib/types";
import { cn, formatCurrency } from "@/lib/utils";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/primitives";

export default function DashboardPage() {
  const { t } = useLanguage();
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [summary, an] = await Promise.all([api.getDashboard(), api.getAnalytics()]);
      setData(summary);
      setAnalytics(an);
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
            <p className="text-sm text-rose-700 mt-1">{error}</p>
          </div>
          <Button variant="outline" onClick={load}>
            <RefreshCw className="h-4 w-4" /> {t("refresh")}
          </Button>
        </CardContent>
      </Card>
    );
  }

  const maxSpend = Math.max(
    ...(analytics?.supplier_scorecards.map((s) => s.total_spend) || [1]),
    1
  );
  const totalZoneValue =
    analytics?.warehouse_zones.reduce((acc, z) => acc + z.estimated_value, 0) || 1;

  const handleExportScorecardCsv = () => {
    if (!analytics) return;
    exportToCsv(
      "supplier_quality_scorecard.csv",
      ["Code", "Supplier", "Country", "POs", "Total Spend", "Quality Pass %", "Invoice Accuracy %", "Score", "Grade"],
      analytics.supplier_scorecards.map((s) => [
        s.supplier_code,
        s.supplier_name,
        s.country || "",
        s.total_pos,
        s.total_spend,
        s.quality_pass_rate,
        s.invoice_accuracy_rate,
        s.overall_score,
        s.grade,
      ])
    );
  };

  const handlePrintScorecard = () => {
    if (!analytics) return;
    printReport(
      t("scorecardTitle"),
      [t("colSupplier"), t("colOrdersSpend"), t("colQualityRate"), t("colInvoiceAcc"), t("colScore")],
      analytics.supplier_scorecards.map((s) => [
        `${s.supplier_code} — ${s.supplier_name}`,
        `${s.total_pos} POs / ${formatCurrency(s.total_spend)}`,
        `${s.quality_pass_rate}% (${s.conforming_batches}/${s.total_batches})`,
        `${s.invoice_accuracy_rate}% (${s.matched_invoices}/${s.total_invoices})`,
        `${s.overall_score}/100 (${s.grade})`,
      ])
    );
  };

  return (
    <div className="space-y-6">
      {/* Large Centered MRIGLA Brand Identity Hero Banner */}
      <Card className="overflow-hidden border-[#CBD9E8] bg-gradient-to-b from-white via-white to-[#F2F6FA]">
        <div className="h-1.5 w-full bg-gradient-to-r from-[#0F2942] via-[#10B981] to-[#0F2942]" />
        <CardContent className="px-6 py-7 flex flex-col items-center text-center">
          <div className="flex items-center justify-center gap-4">
            <MriglaLogo size={64} className="shadow-md ring-2 ring-[#0F2942]/10" />
            <div className="text-start">
              <div className="flex items-center gap-2.5">
                <span className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#0F2942]">
                  {t("appName").replace(/\s*ERP$/i, "")}
                </span>
                <span className="inline-flex items-center rounded-full bg-[#059669] px-3 py-1 text-xs font-bold uppercase tracking-widest text-white shadow-sm">
                  ERP
                </span>
              </div>
              <div className="text-xs font-semibold uppercase tracking-widest text-slate-500 mt-0.5">
                {t("appSubtitle")}
              </div>
            </div>
          </div>

          <p className="mt-4 text-lg sm:text-xl font-bold text-[#0F2942] max-w-2xl">
            {t("heroSlogan")}
          </p>
          <p className="mt-1 text-sm text-slate-500 max-w-2xl">
            {t("heroSubSlogan")}
          </p>

          {/* Connected Departments Live Flow Strip */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs font-semibold">
            <Link href="/procurement" className="rounded-full bg-[#EEF3F8] border border-[#CBD9E8] text-[#0F2942] px-3 py-1 hover:bg-[#DFE9F3] transition-colors">
              {t("flowProc")}
            </Link>
            <ArrowRight className="h-3.5 w-3.5 text-[#10B981] rtl:rotate-180" />
            <Link href="/ocr-review" className="rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-1 hover:bg-emerald-100 transition-colors">
              {t("flowQa")}
            </Link>
            <ArrowRight className="h-3.5 w-3.5 text-[#10B981] rtl:rotate-180" />
            <Link href="/inventory" className="rounded-full bg-amber-50 border border-amber-200 text-amber-800 px-3 py-1 hover:bg-amber-100 transition-colors">
              {t("flowStock")}
            </Link>
            <ArrowRight className="h-3.5 w-3.5 text-[#10B981] rtl:rotate-180" />
            <Link href="/finance" className="rounded-full bg-[#EEF3F8] border border-[#CBD9E8] text-[#0F2942] px-3 py-1 hover:bg-[#DFE9F3] transition-colors">
              {t("flowFin")}
            </Link>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <Link href="/dock-upload">
              <Button size="md">
                <Camera className="h-4 w-4 text-[#10B981]" /> {t("dockUploadBtn")}
              </Button>
            </Link>
            <Button variant="outline" size="md" onClick={load}>
              <RefreshCw className="h-4 w-4" /> {t("refresh")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {t("kpiPendingPos")}
              </span>
              <div className="h-9 w-9 rounded-xl bg-[#EEF3F8] text-[#0F2942] flex items-center justify-center">
                <FileText className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-bold text-slate-900">{data.pending_pos}</span>
              <span className="text-xs text-slate-500">/ {data.total_pos}</span>
            </div>
            <Link href="/procurement" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#0F2942] hover:text-[#059669]">
              {t("viewPoPipeline")} <ArrowRight className="h-3 w-3 rtl:rotate-180" />
            </Link>
          </CardContent>
        </Card>

        <Card className={data.blocked_batches > 0 ? "border-rose-200 bg-rose-50/30" : ""}>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {t("kpiBlockedBatches")}
              </span>
              <div className="h-8 w-8 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center">
                <ShieldAlert className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-bold text-rose-700">{data.blocked_batches}</span>
            </div>
            <Link href="/inventory?tab=BLOCKING_ZONE" className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-rose-700 hover:underline">
              {t("inspectQuarantine")} <ArrowRight className="h-3 w-3 rtl:rotate-180" />
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {t("kpiOcrRate")}
              </span>
              <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <Sparkles className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-bold text-slate-900">{data.ocr_automation_rate}%</span>
              <span className="text-xs text-slate-500">({data.avg_ocr_confidence}%)</span>
            </div>
            <Link href="/ocr-review" className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-amber-700 hover:underline">
              {data.ocr_needs_review} {t("awaitingHitl")} <ArrowRight className="h-3 w-3 rtl:rotate-180" />
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {t("kpiStockValue")}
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
              <span>{data.invoices_pending_approval} AP</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Operations Split Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>{t("recentOcrTitle")}</CardTitle>
              <CardDescription>{t("recentOcrDesc")}</CardDescription>
            </div>
            <Link href="/ocr-review">
              <Button variant="outline" size="sm">
                <ClipboardCheck className="h-3.5 w-3.5" /> {t("openHitlQueue")}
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
                        {Math.round(doc.confidence_score * 100)}%
                      </span>
                      <Badge variant={badgeVariant}>{doc.status.replace("_", " ")}</Badge>
                      <Link
                        href={`/ocr-review?docId=${doc.id}`}
                        className="text-xs font-semibold text-blue-600 hover:underline"
                      >
                        HITL
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-rose-600" />
                {t("blockingAlertsTitle")}
              </CardTitle>
              <CardDescription>{t("blockingAlertsDesc")}</CardDescription>
            </div>
            <Link href="/inventory">
              <Button variant="ghost" size="sm">
                {t("manage")}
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
                    <strong>
                      {batch.quantity} {batch.item?.unit_of_measure}
                    </strong>
                  </span>
                  <Link
                    href="/inventory?tab=BLOCKING_ZONE"
                    className="font-semibold text-rose-700 hover:underline"
                  >
                    Release / Recycle / Destroy
                  </Link>
                </div>
              </div>
            ))}
            {data.blocked_batch_alerts.length === 0 && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-5 text-center">
                <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
                <p className="mt-2 text-sm font-semibold text-emerald-900">{t("zeroBlocked")}</p>
                <p className="text-xs text-emerald-700 mt-0.5">{t("zeroBlockedDesc")}</p>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>{t("financeMatchTitle")}</span>
                <Link href="/finance" className="text-blue-600 font-semibold hover:underline">
                  {t("apQueue")}
                </Link>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-emerald-50 border border-emerald-100 p-2.5 text-center">
                  <div className="text-lg font-bold text-emerald-700">{data.invoices_matched}</div>
                  <div className="text-[11px] font-medium text-emerald-800">{t("matchedInvoices")}</div>
                </div>
                <div className="rounded-lg bg-amber-50 border border-amber-100 p-2.5 text-center">
                  <div className="text-lg font-bold text-amber-700">{data.invoices_discrepancy}</div>
                  <div className="text-[11px] font-medium text-amber-800">{t("discrepanciesHeld")}</div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Executive Analytics Charts & Supplier Quality Scorecard */}
      {analytics && (
        <div className="space-y-6 pt-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-blue-600" />
            <h2 className="text-lg font-bold text-slate-900">{t("analyticsSection")}</h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Chart 1: Spend by Supplier */}
            <Card>
              <CardHeader>
                <CardTitle>{t("spendChartTitle")}</CardTitle>
                <CardDescription>{t("spendChartDesc")}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3.5">
                {analytics.supplier_scorecards.map((sup) => {
                  const pct = Math.max(4, Math.round((sup.total_spend / maxSpend) * 100));
                  return (
                    <div key={sup.supplier_id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800 truncate">{sup.supplier_name}</span>
                        <span className="font-mono font-bold text-slate-900 shrink-0">
                          {formatCurrency(sup.total_spend)}
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0F2942] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {sup.total_pos} PO(s) • {sup.country || "Global"}
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            {/* Chart 2: OCR Pipeline by Document Type */}
            <Card>
              <CardHeader>
                <CardTitle>{t("ocrChartTitle")}</CardTitle>
                <CardDescription>{t("ocrChartDesc")}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3.5">
                {analytics.ocr_by_type.map((stat) => {
                  const appPct = stat.total ? Math.round((stat.approved / stat.total) * 100) : 0;
                  const revPct = stat.total ? Math.round((stat.needs_review / stat.total) * 100) : 0;
                  const rejPct = stat.total ? Math.max(0, 100 - appPct - revPct) : 0;
                  return (
                    <div key={stat.doc_type} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800">
                          {DOC_TYPE_LABELS[stat.doc_type as OCRDocType] || stat.doc_type}
                        </span>
                        <span className="font-mono text-slate-600">
                          {stat.total} docs • {stat.avg_confidence}%
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
                        {appPct > 0 && <div className="bg-emerald-500 h-full" style={{ width: `${appPct}%` }} />}
                        {revPct > 0 && <div className="bg-amber-400 h-full" style={{ width: `${revPct}%` }} />}
                        {rejPct > 0 && <div className="bg-rose-500 h-full" style={{ width: `${rejPct}%` }} />}
                      </div>
                      <div className="flex gap-3 text-[10px] text-slate-500">
                        <span className="text-emerald-700">✓ {stat.approved}</span>
                        <span className="text-amber-700">⚑ {stat.needs_review}</span>
                        <span className="text-rose-700">✕ {stat.rejected}</span>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            {/* Chart 3: Warehouse Zone Distribution */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Warehouse className="h-4 w-4 text-indigo-600" />
                  {t("warehouseDistTitle")}
                </CardTitle>
                <CardDescription>{t("warehouseDistDesc")}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {/* Segmented Bar */}
                <div className="h-3.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
                  {analytics.warehouse_zones.map((z) => {
                    const pct = Math.round((z.estimated_value / totalZoneValue) * 100);
                    if (pct <= 0) return null;
                    const color =
                      z.warehouse_type === "MAIN"
                        ? "bg-emerald-500"
                        : z.warehouse_type === "BUFFER"
                        ? "bg-amber-400"
                        : "bg-rose-500";
                    return <div key={z.warehouse_type} className={cn("h-full", color)} style={{ width: `${pct}%` }} />;
                  })}
                </div>
                <div className="space-y-2 pt-1">
                  {analytics.warehouse_zones.map((z) => (
                    <div
                      key={z.warehouse_type}
                      className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                    >
                      <div>
                        <Badge
                          variant={
                            z.warehouse_type === "BLOCKING_ZONE"
                              ? "danger"
                              : z.warehouse_type === "BUFFER"
                              ? "warning"
                              : "success"
                          }
                        >
                          {z.warehouse_type}
                        </Badge>
                        <span className="ms-2 text-slate-600">{z.batch_count} lots</span>
                      </div>
                      <span className="font-mono font-bold text-slate-900">
                        {formatCurrency(z.estimated_value)}
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Supplier Quality & Compliance Scorecard Table */}
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Award className="h-5 w-5 text-amber-500" />
                  {t("scorecardTitle")}
                </CardTitle>
                <CardDescription>{t("scorecardDesc")}</CardDescription>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={handleExportScorecardCsv}>
                  <Download className="h-3.5 w-3.5" /> {t("exportCsv")}
                </Button>
                <Button variant="outline" size="sm" onClick={handlePrintScorecard}>
                  <Printer className="h-3.5 w-3.5" /> {t("printPdf")}
                </Button>
              </div>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-y border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="text-start px-4 py-3">{t("colSupplier")}</th>
                    <th className="text-start px-4 py-3">{t("colOrdersSpend")}</th>
                    <th className="text-start px-4 py-3">{t("colQualityRate")}</th>
                    <th className="text-start px-4 py-3">{t("colInvoiceAcc")}</th>
                    <th className="text-end px-4 py-3">{t("colScore")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.supplier_scorecards.map((s) => (
                    <tr key={s.supplier_id} className="hover:bg-slate-50">
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-slate-900">{s.supplier_name}</div>
                        <div className="text-xs font-mono text-slate-500">
                          {s.supplier_code} • {s.country || "—"}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-mono font-semibold text-slate-900">
                          {formatCurrency(s.total_spend)}
                        </div>
                        <div className="text-xs text-slate-500">{s.total_pos} PO(s)</div>
                      </td>
                      <td className="px-4 py-3.5 min-w-[160px]">
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-mono font-bold text-slate-800">{s.quality_pass_rate}%</span>
                          <span className="text-slate-500">
                            {s.conforming_batches}/{s.total_batches} lots
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={cn(
                              "h-full rounded-full",
                              s.quality_pass_rate >= 85
                                ? "bg-emerald-500"
                                : s.quality_pass_rate >= 60
                                ? "bg-amber-400"
                                : "bg-rose-500"
                            )}
                            style={{ width: `${s.quality_pass_rate}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3.5 min-w-[160px]">
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-mono font-bold text-slate-800">{s.invoice_accuracy_rate}%</span>
                          <span className="text-slate-500">
                            {s.matched_invoices}/{s.total_invoices} inv
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={cn(
                              "h-full rounded-full",
                              s.invoice_accuracy_rate >= 85
                                ? "bg-[#0F2942]"
                                : s.invoice_accuracy_rate >= 60
                                ? "bg-amber-400"
                                : "bg-rose-500"
                            )}
                            style={{ width: `${s.invoice_accuracy_rate}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-end">
                        <div className="inline-flex items-center gap-2">
                          <span className="font-mono font-bold text-slate-900">{s.overall_score}</span>
                          <Badge
                            variant={
                              s.grade === "A"
                                ? "success"
                                : s.grade === "B"
                                ? "info"
                                : s.grade === "C"
                                ? "warning"
                                : "danger"
                            }
                          >
                            Grade {s.grade}
                          </Badge>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
