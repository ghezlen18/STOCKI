"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Download,
  Flame,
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
import { CustomFieldDefinition, FEFOConsumeResponse, Item, LowStockAlert, StockBatch, Warehouse, WarehouseType } from "@/lib/types";
import { CustomAttributeBadges, CustomAttributesForm } from "@/components/CustomAttributes";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

function InventoryContent() {
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as WarehouseType | "ALL") || "ALL";
  const { user } = useAuth();
  const { t } = useLanguage();

  const [tab, setTab] = useState<WarehouseType | "ALL">(initialTab);
  const [batches, setBatches] = useState<StockBatch[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [lowStock, setLowStock] = useState<LowStockAlert[]>([]);
  const [batchFields, setBatchFields] = useState<CustomFieldDefinition[]>([]);
  const [batchAttrDraft, setBatchAttrDraft] = useState<Record<string, unknown>>({});
  const [savingAttrs, setSavingAttrs] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [selectedBatch, setSelectedBatch] = useState<StockBatch | null>(null);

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
      const [list, whList, itList, lowList, cfList] = await Promise.all([
        api.listBatches(wh),
        api.listWarehouses(),
        api.listItems(),
        api.getLowStockAlerts(),
        api.listCustomFields("STOCK_BATCH").catch(() => [] as CustomFieldDefinition[]),
      ]);
      setBatches(list);
      setWarehouses(whList);
      setItems(itList);
      setLowStock(lowList);
      setBatchFields(cfList);
      if (itList[0] && !consumeItemId) setConsumeItemId(String(itList[0].id));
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
          <Button size="sm" onClick={() => { setShowConsume((v) => !v); setConsumeResult(null); }}>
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

      {actionError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {actionError}
        </div>
      )}

      {/* FEFO Production Picking Card */}
      {showConsume && (
        <Card className="border-blue-300 bg-blue-50/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <PackageMinus className="h-4 w-4 text-blue-600" />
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
        <Card className="border-indigo-300 bg-indigo-50/40">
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
                          className="font-mono font-bold text-slate-900 hover:text-blue-600 hover:underline"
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
                      <div className="text-xs font-mono text-slate-500">{b.item?.sku}</div>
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
                      <Badge
                        variant={
                          b.warehouse?.warehouse_type === "BLOCKING_ZONE"
                            ? "danger"
                            : b.warehouse?.warehouse_type === "BUFFER"
                            ? "warning"
                            : "info"
                        }
                        className="mt-1"
                      >
                        {b.warehouse?.warehouse_type}
                      </Badge>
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
                        <div className="flex items-center justify-end gap-1">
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
