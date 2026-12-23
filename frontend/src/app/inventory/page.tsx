"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRightLeft,
  Boxes,
  CheckCircle2,
  Clock,
  Download,
  Factory,
  Flame,
  FlaskConical,
  GitBranch,
  MapPin,
  Package,
  PackageMinus,
  Printer,
  Recycle,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
} from "lucide-react";
import { api } from "@/lib/api";
import { exportToCsv, printReport } from "@/lib/export";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import {
  CustomFieldDefinition,
  FEFOConsumeResponse,
  Item,
  LowStockAlert,
  QCWorkflowStage,
  StockBatch,
  Warehouse,
  WarehouseType,
} from "@/lib/types";
import { CustomAttributeBadges, CustomAttributesForm } from "@/components/CustomAttributes";
import { BatchGenealogyModal } from "@/components/BatchGenealogyModal";
import { WarehouseStorageOptimizer } from "@/components/WarehouseStorageOptimizer";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

function InventoryContent() {
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as WarehouseType | "ALL") || "ALL";
  const { user } = useAuth();
  const { t } = useLanguage();

  const [viewMode, setViewMode] = useState<"batches" | "optimizer">("batches");
  const [tab, setTab] = useState<WarehouseType | "ALL">(initialTab);
  const [batches, setBatches] = useState<StockBatch[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [lowStock, setLowStock] = useState<LowStockAlert[]>([]);
  const [qcStages, setQcStages] = useState<QCWorkflowStage[]>([]);
  const [batchFields, setBatchFields] = useState<CustomFieldDefinition[]>([]);
  const [batchAttrDraft, setBatchAttrDraft] = useState<Record<string, unknown>>({});
  const [savingAttrs, setSavingAttrs] = useState(false);
  const [loading, setLoading] = useState(true);

  // Produce Next QC Stage state (Raw -> Semi-Finished -> Final)
  const [showProduce, setShowProduce] = useState(false);
  const [prodStageCode, setProdStageCode] = useState("SEMI_FINISHED");
  const [prodOutItemId, setProdOutItemId] = useState("");
  const [prodLotNum, setProdLotNum] = useState(`LOT-SF-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`);
  const [prodOutQty, setProdOutQty] = useState("200");
  const [prodWoRef, setProdWoRef] = useState("OF-2026-01");
  const [prodInputBatchId, setProdInputBatchId] = useState("");
  const [prodInputQty, setProdInputQty] = useState("100");
  const [prodBusy, setProdBusy] = useState(false);

  // Internal Quality Lab Inspection state
  const [inspectBatch, setInspectBatch] = useState<StockBatch | null>(null);
  const [inspectValues, setInspectValues] = useState<Record<string, string>>({});
  const [inspectNotes, setInspectNotes] = useState("");
  const [inspectBusy, setInspectBusy] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [selectedBatch, setSelectedBatch] = useState<StockBatch | null>(null);
  const [traceBatchId, setTraceBatchId] = useState<number | null>(null);

  // FEFO Outbound Consumption modal state
  const [showConsume, setShowConsume] = useState(false);
  const [consumeItemId, setConsumeItemId] = useState("");
  const [consumeQty, setConsumeQty] = useState("100");
  const [consumeRef, setConsumeRef] = useState("PROD-WO-2026-01");
  const [consumeResult, setConsumeResult] = useState<FEFOConsumeResponse | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Warehouse Transfer modal state
  const [transferBatch, setTransferBatch] = useState<StockBatch | null>(null);
  const [transferToWhId, setTransferToWhId] = useState("");
  const [transferQty, setTransferQty] = useState("");

  const load = async (wh: WarehouseType | "ALL" = tab) => {
    setLoading(true);
    try {
      const [list, whList, itList, lowList, cfList, stList] = await Promise.all([
        api.listBatches(wh),
        api.listWarehouses(),
        api.listItems(),
        api.getLowStockAlerts(),
        api.listCustomFields("STOCK_BATCH").catch(() => [] as CustomFieldDefinition[]),
        api.listQcStages().catch(() => [] as QCWorkflowStage[]),
      ]);
      setBatches(list);
      setWarehouses(whList);
      setItems(itList);
      setLowStock(lowList);
      setBatchFields(cfList);
      setQcStages(stList);
      if (itList[0] && !consumeItemId) setConsumeItemId(String(itList[0].id));
      if (!prodOutItemId) {
        const semi = itList.find((x) => x.category === "SEMI_FINISHED") || itList[0];
        if (semi) setProdOutItemId(String(semi.id));
      }
      if (!prodInputBatchId) {
        const conf = list.find((b) => b.conformity_status === "CONFORMING" && b.quantity > 0);
        if (conf) setProdInputBatchId(String(conf.id));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  useEffect(() => {
    if (selectedBatch) {
      setBatchAttrDraft({ ...(selectedBatch.custom_attributes || {}) });
    }
  }, [selectedBatch]);

  const handleSaveBatchAttrs = async () => {
    if (!selectedBatch) return;
    setSavingAttrs(true);
    setActionError(null);
    try {
      const updated = await api.updateBatchAttributes(selectedBatch.id, batchAttrDraft);
      setSelectedBatch(updated);
      setBatches((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to save batch attributes");
    } finally {
      setSavingAttrs(false);
    }
  };

  const handleProduceStage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodOutItemId) return;
    setProdBusy(true);
    setActionError(null);
    try {
      await api.produceStageBatch({
        output_item_id: Number(prodOutItemId),
        output_lot_number: prodLotNum.trim(),
        output_quantity: parseFloat(prodOutQty) || 1,
        qc_stage_code: prodStageCode,
        work_order_ref: prodWoRef || undefined,
        inputs: prodInputBatchId
          ? [{ batch_id: Number(prodInputBatchId), quantity: parseFloat(prodInputQty) || 1 }]
          : [],
      });
      setShowProduce(false);
      setProdLotNum(`LOT-SF-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`);
      await load(tab);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to produce stage batch");
    } finally {
      setProdBusy(false);
    }
  };

  const openLabInspect = (b: StockBatch) => {
    const st = qcStages.find((s) => s.stage_code === b.qc_stage_code);
    const params = new Set<string>(st?.required_parameters || []);
    if (b.item?.min_ph != null || b.item?.max_ph != null) params.add("ph");
    if (b.item?.max_moisture != null) params.add("moisture");
    if (b.item?.min_brix != null || b.item?.max_brix != null) params.add("brix");
    for (const sp of b.item?.quality_specs || []) params.add(sp.parameter_name);
    if (params.size === 0) params.add("ph");
    const init: Record<string, string> = {};
    params.forEach((p) => {
      init[p] = p === "ph" ? "7.0" : p === "moisture" ? "3.5" : "99.5";
    });
    setInspectValues(init);
    setInspectNotes("");
    setInspectBatch(b);
  };

  const handleSubmitInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectBatch) return;
    setInspectBusy(true);
    setActionError(null);
    try {
      const measurements: Record<string, number> = {};
      Object.entries(inspectValues).forEach(([k, v]) => {
        const n = parseFloat(v);
        if (!Number.isNaN(n)) measurements[k] = n;
      });
      await api.inspectBatchQc(inspectBatch.id, {
        measurements,
        notes: inspectNotes || undefined,
      });
      setInspectBatch(null);
      await load(tab);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Lab QC inspection failed");
    } finally {
      setInspectBusy(false);
    }
  };

  const handleDisposition = async (
    batchId: number,
    action: "RELEASE" | "RECYCLE" | "DESTROY"
  ) => {
    setBusyId(batchId);
    setActionError(null);
    try {
      const updated = await api.batchDisposition(batchId, {
        action,
        performed_by: "Quality Manager",
        notes: `Executed ${action} from FEFO Inventory Console`,
      });
      await load(tab);
      if (selectedBatch?.id === batchId) {
        setSelectedBatch(updated);
      }
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusyId(null);
    }
  };

  const handleFefoConsume = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consumeItemId) return;
    setActionError(null);
    setConsumeResult(null);
    try {
      const res = await api.consumeStockFefo({
        item_id: Number(consumeItemId),
        quantity: parseFloat(consumeQty) || 0,
        production_ref: consumeRef,
      });
      setConsumeResult(res);
      await load(tab);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "FEFO consumption failed");
    }
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferBatch || !transferToWhId) return;
    setActionError(null);
    try {
      await api.transferBatch(transferBatch.id, {
        to_warehouse_id: Number(transferToWhId),
        quantity: transferQty ? parseFloat(transferQty) : undefined,
      });
      setTransferBatch(null);
      setTransferQty("");
      await load(tab);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Transfer failed");
    }
  };

  const exportInventoryCsv = () => {
    exportToCsv(
      "fefo_inventory.csv",
      ["Lot Number", "SKU", "Item", "Warehouse", "Zone", "Qty", "Unit", "Expiry Date", "Days Left", "Status"],
      batches.map((b) => [
        b.lot_number,
        b.item?.sku || "",
        b.item?.name || "",
        b.warehouse?.name || "",
        b.warehouse?.warehouse_type || "",
        b.quantity,
        b.item?.unit_of_measure || "",
        b.expiry_date,
        b.days_until_expiry,
        b.conformity_status,
      ])
    );
  };

  const printInventory = () => {
    printReport(
      "FEFO Inventory & Blocking Zone Report",
      ["Lot", "Item", "Warehouse", "Qty", "Expiry", "Status"],
      batches.map((b) => [
        b.lot_number,
        `${b.item?.sku} — ${b.item?.name}`,
        `${b.warehouse?.name} (${b.warehouse?.warehouse_type})`,
        `${b.quantity} ${b.item?.unit_of_measure}`,
        `${b.expiry_date} (${b.days_until_expiry}d)`,
        b.conformity_status,
      ])
    );
  };

  const blockedCount = batches.filter((b) => b.conformity_status === "BLOCKED").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {t("invTitle")}
          </h1>
          <p className="text-sm text-slate-500">
            {t("invSubtitle")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="success" onClick={() => { setViewMode("batches"); setShowProduce((v) => !v); }}>
            <Factory className="h-4 w-4" /> {t("produceStageBtn")}
          </Button>
          <Button size="sm" onClick={() => { setViewMode("batches"); setShowConsume((v) => !v); setConsumeResult(null); }}>
            <PackageMinus className="h-4 w-4" /> {t("issueStockBtn")}
          </Button>
          <Button variant="outline" size="sm" onClick={exportInventoryCsv}>
            <Download className="h-3.5 w-3.5" /> {t("exportCsv")}
          </Button>
          <Button variant="outline" size="sm" onClick={printInventory}>
            <Printer className="h-3.5 w-3.5" /> {t("printPdf")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => load(tab)}>
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Primary View Switcher: Multi-Stage FEFO Batches vs 2D Floor Map & Storage Optimizer */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setViewMode("batches")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all",
            viewMode === "batches"
              ? "bg-brand text-white shadow-sm"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-brand-soft"
          )}
        >
          <Package className={cn("h-4 w-4", viewMode === "batches" ? "text-brand-accent" : "text-slate-400")} />
          {t("invViewBatches")} ({batches.length})
        </button>
        <button
          type="button"
          onClick={() => setViewMode("optimizer")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all",
            viewMode === "optimizer"
              ? "bg-brand text-white shadow-sm"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-brand-soft"
          )}
        >
          <Boxes className={cn("h-4 w-4", viewMode === "optimizer" ? "text-brand-accent" : "text-slate-400")} />
          {t("invViewOptimizer")}
        </button>
      </div>

      {viewMode === "optimizer" ? (
        <WarehouseStorageOptimizer warehouses={warehouses} onMutated={() => load(tab)} />
      ) : (
      <>

      {actionError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {actionError}
        </div>
      )}

      {/* Multi-Stage Production Conversion Card (Raw -> Semi-Finished -> Final) */}
      {showProduce && (
        <Card className="border-2 border-brand-accent-bg/30 bg-emerald-50/20">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base text-brand">
              <Factory className="h-4 w-4 text-brand-accent-text" />
              {t("produceStageBtn")}
            </CardTitle>
            <CardDescription>
              Consumes conforming parent stock and creates the next-stage batch with full GMP traceability. Stages with Auto-Quarantine lock automatically in Blocking Zone until Quality Lab releases them.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleProduceStage} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="text-xs font-semibold text-slate-600">Target QC Workflow Stage</label>
                <select
                  value={prodStageCode}
                  onChange={(e) => setProdStageCode(e.target.value)}
                  className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {qcStages.map((st) => (
                    <option key={st.id} value={st.stage_code}>
                      {st.stage_name} {st.auto_quarantine ? "(Auto-Quarantine)" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Output Item (Semi-Finished / Final)</label>
                <select
                  value={prodOutItemId}
                  onChange={(e) => setProdOutItemId(e.target.value)}
                  className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {items.map((it) => (
                    <option key={it.id} value={it.id}>
                      [{it.category}] {it.sku} — {it.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">New Output Lot #</label>
                <Input value={prodLotNum} onChange={(e) => setProdLotNum(e.target.value)} required />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Output Quantity</label>
                <Input type="number" step="0.01" value={prodOutQty} onChange={(e) => setProdOutQty(e.target.value)} required />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Parent Conforming Lot (Traceability)</label>
                <select
                  value={prodInputBatchId}
                  onChange={(e) => setProdInputBatchId(e.target.value)}
                  className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="">None (Standalone)</option>
                  {batches
                    .filter((b) => b.conformity_status === "CONFORMING" && b.quantity > 0)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.lot_number} — {b.item?.sku} ({b.quantity} {b.item?.unit_of_measure})
                      </option>
                    ))}
                </select>
              </div>
              <div className="flex gap-2 items-end">
                <div className="flex-1">
                  <label className="text-xs font-semibold text-slate-600">Input Qty Used</label>
                  <Input type="number" step="0.01" value={prodInputQty} onChange={(e) => setProdInputQty(e.target.value)} />
                </div>
                <Button type="submit" disabled={prodBusy}>
                  Create Batch
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Internal Quality Lab Inspection Modal Card */}
      {inspectBatch && (
        <Card className="border-2 border-brand bg-brand-soft/40">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base text-brand">
                <FlaskConical className="h-4 w-4 text-brand-accent-text" />
                Internal Quality Lab Inspection — {inspectBatch.lot_number} ({inspectBatch.qc_stage_code})
              </CardTitle>
              <CardDescription>
                Enter measured lab values for {inspectBatch.item?.name}. Passing all thresholds automatically releases the lot to the optimal Main Warehouse bin.
              </CardDescription>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setInspectBatch(null)}>
              {t("close")}
            </Button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmitInspect} className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {Object.entries(inspectValues).map(([param, val]) => (
                  <div key={param}>
                    <label className="text-xs font-bold uppercase text-brand">{param}</label>
                    <Input
                      type="number"
                      step="any"
                      value={val}
                      onChange={(e) => setInspectValues((prev) => ({ ...prev, [param]: e.target.value }))}
                      required
                    />
                  </div>
                ))}
                <div className="col-span-2">
                  <label className="text-xs font-semibold text-slate-600">Lab Analyst / QP Notes</label>
                  <Input
                    value={inspectNotes}
                    onChange={(e) => setInspectNotes(e.target.value)}
                    placeholder="Sampled & verified per GMP SOP..."
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setInspectBatch(null)}>
                  {t("cancel")}
                </Button>
                <Button type="submit" variant="success" disabled={inspectBusy}>
                  <CheckCircle2 className="h-4 w-4" /> Evaluate Quality Gate & Sign Off
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* 1-Click GMP Batch Genealogy & Recall Modal Card */}
      {traceBatchId !== null && (
        <BatchGenealogyModal
          batchId={traceBatchId}
          onClose={() => setTraceBatchId(null)}
          onRecalled={() => load(tab)}
        />
      )}

      {/* FEFO Production Picking Card */}
      {showConsume && (
        <Card className="border-brand-border bg-brand-soft/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <PackageMinus className="h-4 w-4 text-brand" />
              {t("fefoPickTitle")}
            </CardTitle>
            <CardDescription>{t("fefoPickDesc")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={handleFefoConsume} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-600">{t("itemToConsume")}</label>
                <select
                  value={consumeItemId}
                  onChange={(e) => setConsumeItemId(e.target.value)}
                  className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.sku} — {it.name} ({it.unit_of_measure})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">{t("quantity")}</label>
                <Input type="number" step="0.01" value={consumeQty} onChange={(e) => setConsumeQty(e.target.value)} required />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">{t("workOrderRef")}</label>
                <Input value={consumeRef} onChange={(e) => setConsumeRef(e.target.value)} />
              </div>
              <div className="sm:col-span-4 flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowConsume(false)}>
                  {t("close")}
                </Button>
                <Button type="submit" size="sm">
                  {t("execFefoPick")}
                </Button>
              </div>
            </form>

            {consumeResult && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 space-y-1">
                <div className="font-bold">
                  Issued {consumeResult.consumed_quantity} of {consumeResult.sku} across {consumeResult.allocations.length} FEFO lot(s):
                </div>
                {consumeResult.allocations.map((a) => (
                  <div key={a.batch_id} className="font-mono">
                    • {a.lot_number} (Exp {a.expiry_date}): picked <strong>{a.consumed_quantity}</strong> (remaining: {a.remaining_quantity})
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Warehouse Transfer Modal Card */}
      {transferBatch && (
        <Card className="border-brand-border bg-brand-soft/50">
          <CardHeader>
            <CardTitle className="text-sm">
              Transfer Batch {transferBatch.lot_number} ({transferBatch.quantity} {transferBatch.item?.unit_of_measure}) from {transferBatch.warehouse?.name}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleTransferSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="text-xs font-semibold text-slate-600">{t("destWarehouse")}</label>
                <select
                  value={transferToWhId}
                  onChange={(e) => setTransferToWhId(e.target.value)}
                  className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  required
                >
                  <option value="">{t("selectDestination")}</option>
                  {warehouses
                    .filter((w) => w.id !== transferBatch.warehouse_id && w.warehouse_type !== "BLOCKING_ZONE")
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name} ({w.warehouse_type})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">{t("quantity")}</label>
                <Input
                  type="number"
                  step="0.01"
                  max={transferBatch.quantity}
                  placeholder={`(${transferBatch.quantity})`}
                  value={transferQty}
                  onChange={(e) => setTransferQty(e.target.value)}
                />
              </div>
              <div className="flex gap-2">
                <Button type="submit" size="sm">{t("confirmTransfer")}</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setTransferBatch(null)}>{t("cancel")}</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Low-Stock Reorder Alert Banner */}
      {lowStock.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
            <TrendingDown className="h-4 w-4 text-amber-600" />
            {t("lowStockTitle")} ({lowStock.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {lowStock.map((ls) => (
              <div
                key={ls.item_id}
                className="rounded-lg bg-white border border-amber-200 px-3 py-1.5 text-xs text-slate-800"
              >
                <span className="font-mono font-bold">{ls.sku}</span> ({ls.name}):{" "}
                <strong className="text-rose-700">{ls.current_conforming_qty}</strong> / min {ls.min_stock_level} {ls.unit_of_measure}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Blocking Zone Alert Banner */}
      {blockedCount > 0 && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <ShieldAlert className="h-5 w-5 text-rose-600 shrink-0" />
            <div>
              <div className="text-sm font-bold text-rose-900">
                {blockedCount} — {t("blockedBannerTitle")}
              </div>
              <div className="text-xs text-rose-700">
                {t("blockedBannerDesc")}
              </div>
            </div>
          </div>
          {tab !== "BLOCKING_ZONE" && (
            <Button variant="destructive" size="sm" onClick={() => setTab("BLOCKING_ZONE")}>
              {t("filterBlockingZone")}
            </Button>
          )}
        </div>
      )}

      {/* Warehouse Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { key: "ALL", label: t("tabAllWh") },
            { key: "MAIN", label: t("tabMainWh") },
            { key: "BUFFER", label: t("tabBufferWh") },
            { key: "BLOCKING_ZONE", label: t("tabBlockingWh") },
          ] as const
        ).map((tItem) => (
          <Button
            key={tItem.key}
            size="sm"
            variant={tab === tItem.key ? (tItem.key === "BLOCKING_ZONE" ? "destructive" : "default") : "outline"}
            onClick={() => setTab(tItem.key)}
          >
            {tItem.label}
          </Button>
        ))}
      </div>

      {/* FEFO Stock Table */}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="text-start px-4 py-3">{t("colLotFefo")}</th>
                <th className="text-start px-4 py-3">{t("colItem")}</th>
                <th className="text-start px-4 py-3">{t("colWarehouse")}</th>
                <th className="text-end px-4 py-3">{t("quantity")}</th>
                <th className="text-start px-4 py-3">{t("status")}</th>
                <th className="text-end px-4 py-3">{t("actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batches.map((b, idx) => {
                const isBlocked = b.conformity_status === "BLOCKED";
                const isConforming = b.conformity_status === "CONFORMING" && b.quantity > 0;
                const urgentFefo = isConforming && b.days_until_expiry <= 30;
                return (
                  <tr
                    key={b.id}
                    className={cn(
                      "hover:bg-slate-50/80 transition-colors",
                      isBlocked && "bg-rose-50/40"
                    )}
                  >
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-600">
                          {idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedBatch(b)}
                          className="font-mono font-bold text-slate-900 hover:text-brand hover:underline"
                        >
                          {b.lot_number}
                        </button>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-xs">
                        <Clock className={cn("h-3 w-3", urgentFefo ? "text-amber-600" : "text-slate-400")} />
                        <span className={cn(urgentFefo ? "font-semibold text-amber-700" : "text-slate-500")}>
                          Exp: {b.expiry_date} ({b.days_until_expiry}d)
                        </span>
                      </div>
                    </td>

                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-900">{b.item?.name}</div>
                      <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                        <span className="text-xs font-mono text-slate-500">{b.item?.sku}</span>
                        {b.qc_stage_code && (
                          <span className="rounded bg-brand px-1.5 py-0.5 text-[10px] font-mono font-bold text-white">
                            {b.qc_stage_code}
                          </span>
                        )}
                        {b.parent_batch_ids && b.parent_batch_ids.length > 0 && (
                          <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-mono text-emerald-800">
                            Parents: #{b.parent_batch_ids.join(", #")}
                          </span>
                        )}
                      </div>
                      <CustomAttributeBadges fields={batchFields} values={b.custom_attributes} />
                      {b.block_reason && (
                        <div className="mt-1 text-xs text-rose-700 flex items-center gap-1">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          {b.block_reason}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3.5">
                      <div className="text-xs font-semibold text-slate-800">{b.warehouse?.name}</div>
                      <div className="flex items-center gap-1.5 flex-wrap mt-1">
                        <Badge
                          variant={
                            b.warehouse?.warehouse_type === "BLOCKING_ZONE"
                              ? "danger"
                              : b.warehouse?.warehouse_type === "BUFFER"
                              ? "warning"
                              : "info"
                          }
                        >
                          {b.warehouse?.warehouse_type}
                        </Badge>
                        {b.bin && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-bold text-brand">
                            <MapPin className="h-2.5 w-2.5 text-brand-accent-text" /> {b.bin.code}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 text-end font-mono font-semibold text-slate-900">
                      {b.quantity.toLocaleString()} {b.item?.unit_of_measure}
                    </td>

                    <td className="px-4 py-3.5">
                      <Badge
                        variant={
                          b.conformity_status === "CONFORMING"
                            ? "success"
                            : b.conformity_status === "BLOCKED"
                            ? "danger"
                            : "neutral"
                        }
                      >
                        {b.conformity_status}
                      </Badge>
                    </td>

                    <td className="px-4 py-3.5 text-end">
                      {isBlocked ? (
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setTraceBatchId(b.id)}
                          >
                            <GitBranch className="h-3.5 w-3.5 text-brand-accent-text" /> {t("traceRecallBtn")}
                          </Button>
                          <Button
                            size="sm"
                            variant="default"
                            disabled={busyId === b.id}
                            onClick={() => openLabInspect(b)}
                          >
                            <FlaskConical className="h-3.5 w-3.5" /> {t("runLabQcBtn")}
                          </Button>
                          <Button
                            size="sm"
                            variant="success"
                            disabled={busyId === b.id}
                            onClick={() => handleDisposition(b.id, "RELEASE")}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> {t("releaseBtn")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === b.id}
                            onClick={() => handleDisposition(b.id, "RECYCLE")}
                          >
                            <Recycle className="h-3.5 w-3.5" /> {t("recycleBtn")}
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={busyId === b.id}
                            onClick={() => handleDisposition(b.id, "DESTROY")}
                          >
                            <Flame className="h-3.5 w-3.5" /> {t("destroyBtn")}
                          </Button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-end gap-1 flex-wrap">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setTraceBatchId(b.id)}
                          >
                            <GitBranch className="h-3.5 w-3.5 text-brand-accent-text" /> {t("traceRecallBtn")}
                          </Button>
                          {isConforming && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setTransferBatch(b);
                                setTransferToWhId("");
                                setTransferQty("");
                              }}
                            >
                              <ArrowRightLeft className="h-3.5 w-3.5" /> {t("moveBtn")}
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" onClick={() => setSelectedBatch(b)}>
                            {t("logBtn")}
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!loading && batches.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-500">
                    <Package className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                    {t("noBatchesFound")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Traceability & Lab Results Detail Panel */}
      {selectedBatch && (
        <Card className="border-blue-200">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>
              {selectedBatch.lot_number} — {selectedBatch.item?.name}
            </CardTitle>
            <Button variant="ghost" size="sm" onClick={() => setSelectedBatch(null)}>
              {t("close")}
            </Button>
          </CardHeader>
          <CardContent className="space-y-5">
            {batchFields.length > 0 && (
              <div className="space-y-2">
                <CustomAttributesForm
                  fields={batchFields}
                  values={batchAttrDraft}
                  onChange={setBatchAttrDraft}
                  userRole={user?.role?.name}
                  heading={t("schemaCustomAttrsHeading")}
                  lockedLabel={t("schemaLockedField")}
                />
                <div className="flex justify-end">
                  <Button size="sm" onClick={handleSaveBatchAttrs} disabled={savingAttrs}>
                    {t("save")}
                  </Button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
              <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">{t("transferAuditTrail")}</h4>
              <div className="space-y-2">
                {selectedBatch.transfers.map((tr) => (
                  <div key={tr.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                    <div className="flex items-center justify-between font-semibold text-slate-800">
                      <span>{tr.reason}</span>
                      <span className="font-mono">{tr.quantity} {selectedBatch.item?.unit_of_measure}</span>
                    </div>
                    <p className="text-slate-600 mt-1">{tr.notes}</p>
                    <div className="text-[11px] text-slate-400 mt-1">
                      By {tr.performed_by} • {new Date(tr.created_at).toLocaleString()}
                    </div>
                  </div>
                ))}
                {selectedBatch.transfers.length === 0 && (
                  <p className="text-xs text-slate-500">No transfer logs recorded.</p>
                )}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">COA Lab Results</h4>
              <div className="space-y-2">
                {selectedBatch.lab_results.map((lr) => (
                  <div
                    key={lr.id}
                    className={cn(
                      "rounded-lg border p-3 text-xs flex items-center justify-between",
                      lr.is_within_spec
                        ? "border-emerald-200 bg-emerald-50/50"
                        : "border-rose-200 bg-rose-50/60"
                    )}
                  >
                    <div>
                      <span className="font-bold uppercase text-slate-900">{lr.parameter_name}</span>
                      <span className="ml-2 text-slate-600">
                        Spec: {lr.min_threshold ?? "—"} to {lr.max_threshold ?? "—"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">{lr.measured_value}</span>
                      <Badge variant={lr.is_within_spec ? "success" : "danger"}>
                        {lr.is_within_spec ? "PASS" : "FAIL"}
                      </Badge>
                    </div>
                  </div>
                ))}
                {selectedBatch.lab_results.length === 0 && (
                  <p className="text-xs text-slate-500">No COA lab measurements attached to this batch.</p>
                )}
              </div>
            </div>
            </div>
          </CardContent>
        </Card>
      )}
      </>
      )}
    </div>
  );
}

export default function InventoryPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading FEFO Inventory...</div>}>
      <InventoryContent />
    </Suspense>
  );
}
