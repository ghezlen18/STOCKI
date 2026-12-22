"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Flame,
  Package,
  Recycle,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { api } from "@/lib/api";
import { StockBatch, WarehouseType } from "@/lib/types";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

function InventoryContent() {
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as WarehouseType | "ALL") || "ALL";

  const [tab, setTab] = useState<WarehouseType | "ALL">(initialTab);
  const [batches, setBatches] = useState<StockBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [selectedBatch, setSelectedBatch] = useState<StockBatch | null>(null);

  const load = async (wh: WarehouseType | "ALL" = tab) => {
    setLoading(true);
    try {
      const list = await api.listBatches(wh);
      setBatches(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const handleDisposition = async (
    batchId: number,
    action: "RELEASE" | "RECYCLE" | "DESTROY"
  ) => {
    setBusyId(batchId);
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
    } finally {
      setBusyId(null);
    }
  };

  const blockedCount = batches.filter((b) => b.conformity_status === "BLOCKED").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            FEFO Inventory &amp; Blocking Zone
          </h1>
          <p className="text-sm text-slate-500">
            Real-time batch traceability sorted by First Expired, First Out (FEFO) with quarantine disposition controls.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => load(tab)}>
          <RefreshCw className="h-3.5 w-3.5" /> Refresh Stock
        </Button>
      </div>

      {/* Blocking Zone Alert Banner */}
      {blockedCount > 0 && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <ShieldAlert className="h-5 w-5 text-rose-600 shrink-0" />
            <div>
              <div className="text-sm font-bold text-rose-900">
                {blockedCount} Non-Conforming Batch{blockedCount > 1 ? "es" : ""} Locked in Blocking Zone
              </div>
              <div className="text-xs text-rose-700">
                Quarantined automatically by COA Quality Gate. Requires Quality Manager release, recycle, or destruction.
              </div>
            </div>
          </div>
          {tab !== "BLOCKING_ZONE" && (
            <Button variant="destructive" size="sm" onClick={() => setTab("BLOCKING_ZONE")}>
              Filter Blocking Zone
            </Button>
          )}
        </div>
      )}

      {/* Warehouse Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { key: "ALL", label: "All Warehouses (FEFO)" },
            { key: "MAIN", label: "Main Warehouse" },
            { key: "BUFFER", label: "Buffer Depot" },
            { key: "BLOCKING_ZONE", label: "Blocking Zone" },
          ] as const
        ).map((t) => (
          <Button
            key={t.key}
            size="sm"
            variant={tab === t.key ? (t.key === "BLOCKING_ZONE" ? "destructive" : "default") : "outline"}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </Button>
        ))}
      </div>

      {/* FEFO Stock Table */}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="text-left px-4 py-3">Lot / FEFO Priority</th>
                <th className="text-left px-4 py-3">Item</th>
                <th className="text-left px-4 py-3">Warehouse</th>
                <th className="text-right px-4 py-3">Quantity</th>
                <th className="text-left px-4 py-3">Status</th>
                <th className="text-right px-4 py-3">Quality Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batches.map((b, idx) => {
                const isBlocked = b.conformity_status === "BLOCKED";
                const urgentFefo = b.conformity_status === "CONFORMING" && b.days_until_expiry <= 30;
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

                    <td className="px-4 py-3.5 text-right font-mono font-semibold text-slate-900">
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

                    <td className="px-4 py-3.5 text-right">
                      {isBlocked ? (
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          <Button
                            size="sm"
                            variant="success"
                            disabled={busyId === b.id}
                            onClick={() => handleDisposition(b.id, "RELEASE")}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Release
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === b.id}
                            onClick={() => handleDisposition(b.id, "RECYCLE")}
                          >
                            <Recycle className="h-3.5 w-3.5" /> Recycle
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={busyId === b.id}
                            onClick={() => handleDisposition(b.id, "DESTROY")}
                          >
                            <Flame className="h-3.5 w-3.5" /> Destroy
                          </Button>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setSelectedBatch(b)}
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5" /> Audit Log
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!loading && batches.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-500">
                    <Package className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                    No stock batches found in this warehouse view.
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
              Batch Traceability — {selectedBatch.lot_number} ({selectedBatch.item?.name})
            </CardTitle>
            <Button variant="ghost" size="sm" onClick={() => setSelectedBatch(null)}>
              Close
            </Button>
          </CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Stock Transfer Audit Trail</h4>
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
