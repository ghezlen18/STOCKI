"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  Box,
  Boxes,
  CheckCircle2,
  LayoutGrid,
  MapPin,
  Plus,
  RefreshCw,
  Snowflake,
  Sparkles,
  Thermometer,
} from "lucide-react";
import { api } from "@/lib/api";
import { useLanguage } from "@/context/LanguageContext";
import { StorageOptimizationSummary, Warehouse } from "@/lib/types";
import { Warehouse3DMap } from "@/components/Warehouse3DMap";
import { cn } from "@/lib/utils";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "@/components/ui/primitives";

export function WarehouseStorageOptimizer({
  warehouses,
  onMutated,
}: {
  warehouses: Warehouse[];
  onMutated?: () => void;
}) {
  const { t } = useLanguage();
  const [data, setData] = useState<StorageOptimizationSummary | null>(null);
  const [mapMode, setMapMode] = useState<"3d" | "2d">("3d");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Add Bin form
  const [showAddBin, setShowAddBin] = useState(false);
  const [binWhId, setBinWhId] = useState("");
  const [binCode, setBinCode] = useState("");
  const [binZone, setBinZone] = useState("Fast-Pick Rack");
  const [binAisle, setBinAisle] = useState("A3");
  const [binRack, setBinRack] = useState("R1");
  const [binLevel, setBinLevel] = useState("L1");
  const [binCond, setBinCond] = useState("AMBIENT");
  const [binCap, setBinCap] = useState("2000");
  const [binDist, setBinDist] = useState("2");

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.getStorageOptimization();
      setData(res);
      if (!binWhId && warehouses[0]) setBinWhId(String(warehouses[0].id));
    } catch (e) {
      setMsg({ type: "err", text: e instanceof Error ? e.message : "Failed to load optimizer" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warehouses.length]);

  const handleApplyMove = async (recId: string, batchId: number, targetBinId: number, title: string) => {
    setBusyId(recId);
    setMsg(null);
    try {
      await api.assignBatchBin({ batch_id: batchId, target_bin_id: targetBinId, notes: title });
      setMsg({ type: "ok", text: `Executed storage optimization: ${title}` });
      await load();
      onMutated?.();
    } catch (e) {
      setMsg({ type: "err", text: e instanceof Error ? e.message : "Move failed" });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateBin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!binWhId) return;
    setMsg(null);
    try {
      await api.createWarehouseBin({
        warehouse_id: Number(binWhId),
        code: binCode.trim().toUpperCase(),
        zone_name: binZone.trim(),
        aisle: binAisle.trim(),
        rack: binRack.trim(),
        level: binLevel.trim(),
        storage_condition: binCond,
        max_capacity_units: parseFloat(binCap) || 2000,
        dock_distance_score: parseInt(binDist, 10) || 5,
      });
      setShowAddBin(false);
      setBinCode("");
      setMsg({ type: "ok", text: `Created storage bin ${binCode.trim().toUpperCase()}` });
      await load();
    } catch (err) {
      setMsg({ type: "err", text: err instanceof Error ? err.message : "Failed to create bin" });
    }
  };

  if (loading && !data) {
    return <div className="h-48 rounded-xl border border-slate-200 bg-white animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      {msg && (
        <div
          className={cn(
            "rounded-xl border px-4 py-3 text-sm font-medium flex items-center gap-2",
            msg.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          )}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {msg.text}
        </div>
      )}

      {/* KPI Strip */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="border-t-4 border-t-[#0F2942]">
            <CardContent className="p-4">
              <div className="text-xs font-semibold uppercase text-slate-500">Total Physical Bins</div>
              <div className="mt-1 text-2xl font-extrabold font-mono text-[#0F2942]">{data.total_bins}</div>
              <div className="text-[11px] text-slate-500">
                ABC SKUs: A={data.abc_breakdown.A || 0} · B={data.abc_breakdown.B || 0} · C={data.abc_breakdown.C || 0}
              </div>
            </CardContent>
          </Card>

          <Card className="border-t-4 border-t-[#059669]">
            <CardContent className="p-4">
              <div className="text-xs font-semibold uppercase text-slate-500">Avg Space Fill</div>
              <div className="mt-1 text-2xl font-extrabold font-mono text-[#059669]">{data.avg_fill_pct}%</div>
              <div className="text-[11px] text-slate-500">Across active racks & chambers</div>
            </CardContent>
          </Card>

          <Card className="border-t-4 border-t-amber-500">
            <CardContent className="p-4">
              <div className="text-xs font-semibold uppercase text-slate-500">Smart Actions</div>
              <div className="mt-1 text-2xl font-extrabold font-mono text-amber-600">
                {data.recommendations_count}
              </div>
              <div className="text-[11px] text-slate-500">Slotting, Put-away & FEFO risk</div>
            </CardContent>
          </Card>

          <Card className="border-t-4 border-t-rose-500">
            <CardContent className="p-4">
              <div className="text-xs font-semibold uppercase text-slate-500">Over-Capacity Bins</div>
              <div className="mt-1 text-2xl font-extrabold font-mono text-rose-600">
                {data.overcrowded_bins}
              </div>
              <div className="text-[11px] text-slate-500">&gt; 85% max rack capacity</div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Actionable Smart Storage Recommendations */}
      {data && (
        <Card className="border-2 border-[#0F2942]/15">
          <CardHeader className="border-b border-slate-100 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-[#0F2942]">
                <Sparkles className="h-5 w-5 text-[#059669]" />
                ABC Velocity, Condition & FEFO Storage Recommendations
              </CardTitle>
              <CardDescription>
                One-click optimization moves execute transfers and update bin occupancy + Audit Trail automatically.
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => setShowAddBin((v) => !v)}>
                <Plus className="h-4 w-4" /> {t("addBinBtn")}
              </Button>
              <Button size="sm" variant="outline" onClick={load}>
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-4 space-y-3">
            {showAddBin && (
              <form
                onSubmit={handleCreateBin}
                className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 grid grid-cols-2 md:grid-cols-4 gap-3 mb-4"
              >
                <div>
                  <label className="text-xs font-semibold text-slate-600">Warehouse</label>
                  <select
                    value={binWhId}
                    onChange={(e) => setBinWhId(e.target.value)}
                    className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
                    required
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Bin Code</label>
                  <Input value={binCode} onChange={(e) => setBinCode(e.target.value)} placeholder="A3-COLD" required />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Zone Name</label>
                  <Input value={binZone} onChange={(e) => setBinZone(e.target.value)} required />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Storage Condition</label>
                  <select
                    value={binCond}
                    onChange={(e) => setBinCond(e.target.value)}
                    className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
                  >
                    <option value="AMBIENT">AMBIENT</option>
                    <option value="DRY_15_20C">DRY_15_20C</option>
                    <option value="COLD_2_8C">COLD_2_8C (Cold Chain)</option>
                    <option value="FROZEN">FROZEN (-18°C)</option>
                    <option value="HAZMAT">HAZMAT / Vault</option>
                    <option value="QUARANTINE">QUARANTINE</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Aisle / Rack / Level</label>
                  <div className="flex gap-1">
                    <Input value={binAisle} onChange={(e) => setBinAisle(e.target.value)} placeholder="A1" />
                    <Input value={binRack} onChange={(e) => setBinRack(e.target.value)} placeholder="R1" />
                    <Input value={binLevel} onChange={(e) => setBinLevel(e.target.value)} placeholder="L1" />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Max Capacity (units)</label>
                  <Input type="number" value={binCap} onChange={(e) => setBinCap(e.target.value)} required />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Dock Distance (1=Closest..10)</label>
                  <Input type="number" min={1} max={10} value={binDist} onChange={(e) => setBinDist(e.target.value)} />
                </div>
                <div className="flex items-end gap-2">
                  <Button type="submit" size="sm">
                    {t("save")}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setShowAddBin(false)}>
                    {t("cancel")}
                  </Button>
                </div>
              </form>
            )}

            {data.recommendations.length === 0 ? (
              <div className="rounded-xl bg-emerald-50/50 border border-emerald-200 p-6 text-center text-sm font-medium text-emerald-900">
                All warehouse bins are optimally slotted — zero misplaced or overcrowded lots!
              </div>
            ) : (
              data.recommendations.map((rec) => (
                <div
                  key={rec.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant={rec.priority === "HIGH" ? "danger" : "warning"}>{rec.priority}</Badge>
                      <Badge variant="info">{rec.rec_type.replace("_", " ")}</Badge>
                      <Badge variant="neutral">ABC Class {rec.abc_class}</Badge>
                      <span className="font-mono text-xs text-slate-500">
                        {rec.lot_number} ({rec.item_sku})
                      </span>
                    </div>
                    <div className="font-bold text-sm text-[#0F2942]">{rec.title}</div>
                    <p className="text-xs text-slate-600">{rec.reason}</p>
                    <div className="text-[11px] font-semibold text-[#059669]">{rec.estimated_benefit}</div>
                  </div>
                  {rec.recommended_bin_id && (
                    <Button
                      size="sm"
                      disabled={busyId === rec.id}
                      onClick={() => handleApplyMove(rec.id, rec.batch_id, rec.recommended_bin_id!, rec.title)}
                      className="shrink-0"
                    >
                      <ArrowRight className="h-3.5 w-3.5" /> {t("applyMoveBtn")} ({rec.recommended_bin_code})
                    </Button>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* Interactive 3D Digital Twin OR 2D Warehouse Floor Heatmap */}
      {data && (
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-[#0F2942]">
                <Boxes className="h-5 w-5 text-[#059669]" />
                {mapMode === "3d"
                  ? "Interactive 3D Warehouse Digital Twin"
                  : "2D Warehouse Floor Map & Live Bin Fill Heatmap"}
              </CardTitle>
              <CardDescription>
                Real-time slot occupancy, dock distance score (1 = dock bay → 10 = deep rack), Cold-Chain chambers, Quarantine cage, and animated AI slotting paths.
              </CardDescription>
            </div>
            <div className="flex items-center gap-1.5 rounded-xl bg-slate-100 p-1 border border-slate-200 shrink-0">
              <button
                type="button"
                onClick={() => setMapMode("3d")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all",
                  mapMode === "3d"
                    ? "bg-[#0F2942] text-white shadow-sm"
                    : "text-slate-600 hover:text-[#0F2942]"
                )}
              >
                <Box className={cn("h-3.5 w-3.5", mapMode === "3d" && "text-[#10B981]")} /> 3D Map
              </button>
              <button
                type="button"
                onClick={() => setMapMode("2d")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all",
                  mapMode === "2d"
                    ? "bg-[#0F2942] text-white shadow-sm"
                    : "text-slate-600 hover:text-[#0F2942]"
                )}
              >
                <LayoutGrid className={cn("h-3.5 w-3.5", mapMode === "2d" && "text-[#10B981]")} /> 2D Grid
              </button>
            </div>
          </CardHeader>
          <CardContent>
            {mapMode === "3d" ? (
              <Warehouse3DMap
                bins={data.bins}
                recommendations={data.recommendations}
                onApplyMove={handleApplyMove}
                busyId={busyId}
              />
            ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {data.bins.map((b) => {
              const isCold = b.storage_condition === "COLD_2_8C" || b.storage_condition === "FROZEN";
              const isQuar = b.storage_condition === "QUARANTINE" || b.warehouse_type === "BLOCKING_ZONE";
              return (
                <div
                  key={b.bin_id}
                  className={cn(
                    "rounded-xl border-2 p-4 space-y-3 transition-all",
                    isQuar
                      ? "border-rose-300 bg-rose-50/40"
                      : isCold
                      ? "border-sky-300 bg-sky-50/40"
                      : b.status === "OVER_CAPACITY"
                      ? "border-rose-400 bg-rose-50/30"
                      : "border-slate-200 bg-white"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <MapPin className="h-4 w-4 text-[#0F2942]" />
                        <span className="font-mono font-extrabold text-sm text-[#0F2942]">{b.code}</span>
                      </div>
                      <div className="text-xs font-semibold text-slate-700">{b.zone_name}</div>
                      <div className="text-[11px] text-slate-500">
                        {b.warehouse_code} · {b.aisle}/{b.rack}/{b.level} · Dock Dist {b.dock_distance_score}/10
                      </div>
                    </div>
                    <Badge
                      variant={
                        isQuar
                          ? "danger"
                          : isCold
                          ? "info"
                          : b.status === "OVER_CAPACITY"
                          ? "danger"
                          : b.status === "HIGH"
                          ? "warning"
                          : "success"
                      }
                    >
                      {isCold ? (
                        <span className="inline-flex items-center gap-1">
                          <Snowflake className="h-3 w-3" /> {b.storage_condition}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <Thermometer className="h-3 w-3" /> {b.storage_condition}
                        </span>
                      )}
                    </Badge>
                  </div>

                  {/* Fill Bar */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs font-mono">
                      <span className="text-slate-600">
                        {b.used_units.toLocaleString()} / {b.max_capacity_units.toLocaleString()}
                      </span>
                      <span className="font-bold text-[#0F2942]">{b.fill_pct}%</span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all",
                          b.fill_pct > 85
                            ? "bg-rose-600"
                            : b.fill_pct >= 60
                            ? "bg-amber-500"
                            : "bg-[#059669]"
                        )}
                        style={{ width: `${Math.min(100, b.fill_pct)}%` }}
                      />
                    </div>
                  </div>

                  {/* Lots inside this bin */}
                  <div className="space-y-1.5 pt-1 border-t border-slate-200/70">
                    {b.batches.length === 0 ? (
                      <div className="text-[11px] text-slate-400 italic">Empty slot — ready for put-away</div>
                    ) : (
                      b.batches.map((lot) => (
                        <div
                          key={lot.id}
                          className="rounded-lg bg-white/90 border border-slate-200 px-2.5 py-1.5 text-xs flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-bold text-[#0F2942] truncate">{lot.lot_number}</div>
                            <div className="text-[10px] text-slate-500 truncate">
                              {lot.sku} · {lot.qc_stage_code}
                            </div>
                          </div>
                          <div className="text-end shrink-0 font-mono text-[11px] font-bold">
                            {lot.quantity} {lot.uom}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
            </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
