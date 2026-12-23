"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  GitBranch,
  Mail,
  MapPin,
  Printer,
  ShieldAlert,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { printReport } from "@/lib/export";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { BatchGenealogy, BatchRecallResponse, GenealogyNode } from "@/lib/types";
import { cn, formatCurrency } from "@/lib/utils";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "@/components/ui/primitives";

function NodeCard({
  node,
  focal,
  onSelect,
}: {
  node: GenealogyNode;
  focal?: boolean;
  onSelect?: (batchId: number) => void;
}) {
  const isBlocked = node.conformity_status === "BLOCKED";
  return (
    <button
      type="button"
      onClick={() => onSelect?.(node.batch_id)}
      className={cn(
        "w-full text-start rounded-xl border-2 p-3 transition-all space-y-1.5",
        focal
          ? "border-[#0F2942] bg-[#0F2942] text-white shadow-md"
          : isBlocked
          ? "border-rose-300 bg-rose-50/70 hover:border-rose-400"
          : "border-slate-200 bg-white hover:border-[#059669]"
      )}
    >
      <div className="flex items-center justify-between gap-1.5 flex-wrap">
        <span className={cn("font-mono font-extrabold text-xs", focal ? "text-white" : "text-[#0F2942]")}>
          {node.lot_number}
        </span>
        <Badge
          variant={
            isBlocked
              ? "danger"
              : node.conformity_status === "CONFORMING"
              ? "success"
              : "neutral"
          }
        >
          {node.conformity_status}
        </Badge>
      </div>
      <div className={cn("text-xs font-semibold truncate", focal ? "text-emerald-200" : "text-slate-800")}>
        {node.item_name}
      </div>
      <div className="flex items-center justify-between gap-1 flex-wrap">
        <span
          className={cn(
            "rounded px-1.5 py-0.5 font-mono text-[10px] font-bold",
            focal ? "bg-white/15 text-[#10B981]" : "bg-[#EEF3F8] text-[#0F2942]"
          )}
        >
          {node.qc_stage_code}
        </span>
        <span className={cn("font-mono text-[11px] font-bold", focal ? "text-white" : "text-slate-700")}>
          {node.quantity.toLocaleString()} {node.unit_of_measure}
        </span>
      </div>
      <div
        className={cn(
          "flex items-center justify-between text-[10px] pt-1 border-t",
          focal ? "border-white/15 text-slate-300" : "border-slate-100 text-slate-500"
        )}
      >
        <span className="inline-flex items-center gap-0.5 font-mono">
          <MapPin className="h-2.5 w-2.5" /> {node.bin_code || node.warehouse_code}
        </span>
        <span className="font-mono">{formatCurrency(node.estimated_value)}</span>
      </div>
    </button>
  );
}

export function BatchGenealogyModal({
  batchId,
  onClose,
  onRecalled,
}: {
  batchId: number;
  onClose: () => void;
  onRecalled: () => void;
}) {
  const { t } = useLanguage();
  const { hasPermission } = useAuth();
  const [activeId, setActiveId] = useState<number>(batchId);
  const [tree, setTree] = useState<BatchGenealogy | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [recallReason, setRecallReason] = useState(
    "Post-release GMP / COA stability deviation — precautionary recall"
  );
  const [recalling, setRecalling] = useState(false);
  const [recallResult, setRecallResult] = useState<BatchRecallResponse | null>(null);

  const loadTree = async (id: number) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getBatchGenealogy(id);
      setTree(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load batch genealogy");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setActiveId(batchId);
    setRecallResult(null);
    loadTree(batchId);
  }, [batchId]);

  const handleJump = (nextId: number) => {
    setActiveId(nextId);
    setRecallResult(null);
    loadTree(nextId);
  };

  const handleRecall = async () => {
    if (!tree || !recallReason.trim()) return;
    setRecalling(true);
    setError(null);
    try {
      const res = await api.executeBatchRecall(activeId, {
        reason: recallReason.trim(),
        include_current: true,
      });
      setRecallResult(res);
      await loadTree(activeId);
      onRecalled();
    } catch (e) {
      setError(e instanceof Error ? e.message : "GMP recall failed");
    } finally {
      setRecalling(false);
    }
  };

  const handlePrintRecallReport = () => {
    if (!tree) return;
    const allLots = [...tree.upstream_batches, tree.focal_batch, ...tree.downstream_batches];
    printReport(
      `GMP Batch Genealogy & Recall Report — ${tree.focal_batch.lot_number}`,
      ["Direction", "Lot Number", "Item SKU", "QC Stage", "Warehouse / Bin", "Qty", "Value (DA)", "Status"],
      allLots.map((n) => [
        n.depth < 0 ? "UPSTREAM" : n.depth === 0 ? "FOCAL LOT" : "DOWNSTREAM",
        n.lot_number,
        n.item_sku,
        n.qc_stage_code,
        n.bin_code || n.warehouse_code,
        `${n.quantity} ${n.unit_of_measure}`,
        formatCurrency(n.estimated_value),
        n.conformity_status,
      ])
    );
  };

  const canRecall = hasPermission("quality_disposition");

  return (
    <Card className="border-2 border-[#0F2942] shadow-xl bg-white">
      <CardHeader className="border-b border-slate-200 bg-[#0F2942] text-white rounded-t-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#10B981]">
              <GitBranch className="h-3.5 w-3.5" /> GMP / ISO 22000 TRACEABILITY & RECALL
            </div>
            <CardTitle className="text-white mt-0.5">{t("genealogyTitle")}</CardTitle>
            <CardDescription className="text-slate-300 text-xs mt-0.5">
              {t("genealogySubtitle")}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button size="sm" variant="outline" onClick={handlePrintRecallReport} className="bg-white/10 text-white border-white/25 hover:bg-white/20">
              <Printer className="h-3.5 w-3.5" /> {t("printPdf")}
            </Button>
            <Button size="sm" variant="ghost" onClick={onClose} className="text-white hover:bg-white/15">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-5 space-y-5">
        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {error}
          </div>
        )}

        {recallResult && (
          <div className="rounded-xl border-2 border-rose-400 bg-rose-50 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-extrabold text-rose-900">
              <CheckCircle2 className="h-5 w-5 text-rose-600 shrink-0" />
              GMP Recall Executed — {recallResult.recalled_count} Lot(s) Locked in {recallResult.blocking_zone_code} (
              {formatCurrency(recallResult.total_quarantined_value)})
            </div>
            <div className="text-xs text-rose-800 font-mono">
              Quarantined Lots: <strong>{recallResult.recalled_lot_numbers.join(" → ")}</strong>
            </div>
            {recallResult.impacted_customers.length > 0 && (
              <div className="text-xs text-rose-900 bg-white/80 rounded-lg p-2.5 border border-rose-200">
                <strong>Customer Recall Notification Required:</strong>{" "}
                {recallResult.impacted_customers
                  .map((c) => `${c.customer_name} (${c.invoice_number}${c.customer_email ? ` · ${c.customer_email}` : ""})`)
                  .join(" | ")}
              </div>
            )}
          </div>
        )}

        {loading || !tree ? (
          <div className="h-52 rounded-xl bg-slate-100 animate-pulse" />
        ) : (
          <>
            {/* 5-Stage Horizontal Traceability Pipeline */}
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-3 items-start">
              {/* Col 1: Originating Supplier POs */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                <div className="text-[11px] font-bold uppercase text-slate-600 flex items-center gap-1.5">
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#059669]" />
                  {t("colOriginPo")}
                </div>
                {tree.origin_pos.length === 0 ? (
                  <div className="text-xs text-slate-400 italic py-3">No linked Supplier PO</div>
                ) : (
                  tree.origin_pos.map((po) => (
                    <div key={`${po.po_id}-${po.linked_lot_number}`} className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-1">
                      <div className="font-mono font-bold text-xs text-[#0F2942]">{po.po_number}</div>
                      <div className="text-xs font-medium text-slate-700">{po.supplier_name}</div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        {po.order_date} → {po.linked_lot_number}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Col 2: Upstream Parent Lots */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                <div className="text-[11px] font-bold uppercase text-slate-600 flex items-center gap-1.5">
                  <ArrowRight className="h-3.5 w-3.5 text-[#0F2942]" />
                  {t("colUpstream")} ({tree.upstream_batches.length})
                </div>
                {tree.upstream_batches.length === 0 ? (
                  <div className="text-xs text-slate-400 italic py-3">Root / Incoming Raw Lot</div>
                ) : (
                  tree.upstream_batches.map((n) => (
                    <NodeCard key={n.batch_id} node={n} onSelect={handleJump} />
                  ))
                )}
              </div>

              {/* Col 3: Focal Lot */}
              <div className="rounded-xl border-2 border-[#0F2942]/25 bg-[#EEF3F8]/60 p-3 space-y-2.5">
                <div className="text-[11px] font-bold uppercase text-[#0F2942] flex items-center gap-1.5">
                  <GitBranch className="h-3.5 w-3.5 text-[#059669]" />
                  {t("colFocal")}
                </div>
                <NodeCard node={tree.focal_batch} focal />
              </div>

              {/* Col 4: Downstream Child Lots */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                <div className="text-[11px] font-bold uppercase text-slate-600 flex items-center gap-1.5">
                  <ArrowRight className="h-3.5 w-3.5 text-amber-600" />
                  {t("colDownstream")} ({tree.downstream_batches.length})
                </div>
                {tree.downstream_batches.length === 0 ? (
                  <div className="text-xs text-slate-400 italic py-3">No downstream lots produced yet</div>
                ) : (
                  tree.downstream_batches.map((n) => (
                    <NodeCard key={n.batch_id} node={n} onSelect={handleJump} />
                  ))
                )}
              </div>

              {/* Col 5: Impacted Customer AR Invoices */}
              <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3 space-y-2.5">
                <div className="text-[11px] font-bold uppercase text-rose-800 flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5 text-rose-600" />
                  {t("colImpactedAr")} ({tree.impacted_customers.length})
                </div>
                {tree.impacted_customers.length === 0 ? (
                  <div className="text-xs text-slate-400 italic py-3">Not yet shipped to customers</div>
                ) : (
                  tree.impacted_customers.map((c) => (
                    <div key={c.invoice_id} className="rounded-lg border border-rose-200 bg-white p-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono font-bold text-xs text-rose-900">{c.invoice_number}</span>
                        <Badge variant="danger">NOTIFY</Badge>
                      </div>
                      <div className="text-xs font-bold text-[#0F2942]">{c.customer_name}</div>
                      {c.customer_email && (
                        <div className="text-[10px] text-slate-500 flex items-center gap-1 truncate">
                          <Mail className="h-2.5 w-2.5 shrink-0" /> {c.customer_email}
                        </div>
                      )}
                      <div className="flex items-center justify-between text-[10px] font-mono pt-1 border-t border-slate-100">
                        <span className="text-slate-500">{c.linked_lot_numbers.join(", ")}</span>
                        <span className="font-bold text-rose-700">{formatCurrency(c.total_amount)}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* 1-Click GMP Recall Control Bar */}
            {canRecall && (
              <div className="rounded-xl border-2 border-rose-200 bg-rose-50/50 p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div className="flex-1 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-rose-900">
                    <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0" />
                    Recall Scope: {tree.recallable_batch_count} active lot(s) · Exposure:{" "}
                    <span className="font-mono">{formatCurrency(tree.total_exposure_value)}</span> ·{" "}
                    {tree.impacted_customers.length} B2B customer(s) impacted
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-rose-900">{t("recallReasonLabel")}</label>
                    <Input
                      value={recallReason}
                      onChange={(e) => setRecallReason(e.target.value)}
                      className="bg-white border-rose-300 mt-1"
                    />
                  </div>
                </div>
                <Button
                  variant="destructive"
                  disabled={recalling || tree.recallable_batch_count === 0}
                  onClick={handleRecall}
                  className="shrink-0"
                >
                  <AlertTriangle className="h-4 w-4" />
                  {recalling ? "Recalling..." : t("executeRecallBtn")}
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
