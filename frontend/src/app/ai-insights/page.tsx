"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpenCheck,
  BrainCircuit,
  CheckCircle2,
  Cpu,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { api } from "@/lib/api";
import { useLanguage } from "@/context/LanguageContext";
import {
  AnomalySummary,
  ForecastSummary,
  JournalEntry,
  MLRegistryStatus,
  OCRCorrection,
  WhatIfRequest,
  WhatIfResponse,
} from "@/lib/types";
import { cn, formatCurrency } from "@/lib/utils";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/primitives";

type TabKey = "radar" | "forecast" | "learning" | "ml";

const DEFAULT_SIM: WhatIfRequest = {
  price_shift_pct: 15,
  lead_time_delay_days: 7,
  demand_surge_pct: 20,
  customer_delay_days: 10,
};

export default function AIInsightsPage() {
  const { t } = useLanguage();
  const [tab, setTab] = useState<TabKey>("radar");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [anomalies, setAnomalies] = useState<AnomalySummary | null>(null);
  const [forecast, setForecast] = useState<ForecastSummary | null>(null);
  const [corrections, setCorrections] = useState<OCRCorrection[]>([]);
  const [journal, setJournal] = useState<JournalEntry[]>([]);
  const [mlStatus, setMlStatus] = useState<MLRegistryStatus | null>(null);
  const [retraining, setRetraining] = useState(false);

  // Interactive What-If state
  const [simInput, setSimInput] = useState<WhatIfRequest>(DEFAULT_SIM);
  const [simResult, setSimResult] = useState<WhatIfResponse | null>(null);
  const [simRunning, setSimRunning] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [anomRes, foreRes, corrRes, jourRes, mlRes] = await Promise.all([
        api.getAiAnomalies(),
        api.getAiForecast(),
        api.listLearnedCorrections(),
        api.listJournalEntries().catch(() => [] as JournalEntry[]),
        api.getMlStatus().catch(() => null),
      ]);
      setAnomalies(anomRes);
      setForecast(foreRes);
      setCorrections(corrRes);
      setJournal(jourRes);
      setMlStatus(mlRes);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load AI insights");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const runSimulation = async (req: WhatIfRequest) => {
    setSimRunning(true);
    try {
      const res = await api.runWhatIfSimulation(req);
      setSimResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Simulation failed");
    } finally {
      setSimRunning(false);
    }
  };

  const resetSimulation = () => {
    setSimInput({
      price_shift_pct: 0,
      lead_time_delay_days: 0,
      demand_surge_pct: 0,
      customer_delay_days: 0,
    });
    setSimResult(null);
  };

  const handleRetrainMl = async () => {
    setRetraining(true);
    setError(null);
    try {
      const updated = await api.retrainMlModels();
      setMlStatus(updated);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to retrain ML models");
    } finally {
      setRetraining(false);
    }
  };

  const totalExposure = useMemo(
    () => (anomalies?.anomalies || []).reduce((acc, a) => acc + (a.amount_impact || 0), 0),
    [anomalies]
  );

  const activeDemandList = simResult?.adjusted_forecasts || forecast?.demand_forecasts || [];

  const maxCashBar = useMemo(() => {
    const buckets = forecast?.cash_flow_buckets || [];
    const vals = buckets.flatMap((b) => [b.expected_inflow, b.expected_outflow]);
    return Math.max(1, ...vals);
  }, [forecast]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#0F2942] px-3 py-1 text-[11px] font-bold text-white mb-2">
            <BrainCircuit className="h-3.5 w-3.5 text-[#10B981]" />
            MRIGLA AI ENGINE
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F2942]">{t("aiTitle")}</h1>
          <p className="text-sm text-slate-500 mt-0.5">{t("aiSubtitle")}</p>
        </div>
        <Button variant="outline" size="sm" onClick={loadAll} disabled={loading}>
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> {t("refresh")}
        </Button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setTab("radar")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all",
            tab === "radar"
              ? "bg-[#0F2942] text-white shadow-sm"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-[#EEF3F8]"
          )}
        >
          <ShieldAlert className={cn("h-4 w-4", tab === "radar" ? "text-[#10B981]" : "text-rose-500")} />
          {t("aiTabRadar")}
          {anomalies && anomalies.high_risk_count > 0 && (
            <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
              {anomalies.high_risk_count}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setTab("forecast")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all",
            tab === "forecast"
              ? "bg-[#0F2942] text-white shadow-sm"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-[#EEF3F8]"
          )}
        >
          <TrendingUp className={cn("h-4 w-4", tab === "forecast" ? "text-[#10B981]" : "text-emerald-600")} />
          {t("aiTabForecast")}
        </button>

        <button
          type="button"
          onClick={() => setTab("learning")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all",
            tab === "learning"
              ? "bg-[#0F2942] text-white shadow-sm"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-[#EEF3F8]"
          )}
        >
          <Sparkles className={cn("h-4 w-4", tab === "learning" ? "text-[#10B981]" : "text-[#0F2942]")} />
          {t("aiTabLearning")}
          <span className="rounded-full bg-emerald-100 text-emerald-800 px-1.5 py-0.5 text-[10px] font-bold">
            {corrections.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setTab("ml")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-all",
            tab === "ml"
              ? "bg-[#0F2942] text-white shadow-sm"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-[#EEF3F8]"
          )}
        >
          <Cpu className={cn("h-4 w-4", tab === "ml" ? "text-[#10B981]" : "text-[#059669]")} />
          {t("aiTabMl")}
          <span className="rounded-full bg-[#059669]/15 text-[#059669] px-1.5 py-0.5 text-[10px] font-bold">
            {mlStatus?.models.length || 3}
          </span>
        </button>
      </div>

      {/* TAB 1: ANOMALY & FRAUD RADAR */}
      {tab === "radar" && anomalies && (
        <div className="space-y-5">
          {/* Risk KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border-t-4 border-t-[#0F2942]">
              <CardContent className="p-5">
                <div className="text-xs font-semibold uppercase text-slate-500">{t("aiRiskIndex")}</div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold font-mono text-[#0F2942]">
                    {anomalies.overall_risk_index}
                  </span>
                  <span className="text-xs text-slate-400">/ 100</span>
                </div>
                <div className="mt-2 h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all",
                      anomalies.overall_risk_index >= 70
                        ? "bg-rose-600"
                        : anomalies.overall_risk_index >= 40
                        ? "bg-amber-500"
                        : "bg-emerald-500"
                    )}
                    style={{ width: `${anomalies.overall_risk_index}%` }}
                  />
                </div>
              </CardContent>
            </Card>

            <Card className="border-t-4 border-t-rose-500">
              <CardContent className="p-5">
                <div className="text-xs font-semibold uppercase text-slate-500">{t("aiHighAlerts")}</div>
                <div className="mt-2 text-3xl font-extrabold font-mono text-rose-600">
                  {anomalies.high_risk_count}
                </div>
                <div className="mt-1 text-xs text-slate-500">SoD / Price Outlier / QA Quarantine</div>
              </CardContent>
            </Card>

            <Card className="border-t-4 border-t-amber-500">
              <CardContent className="p-5">
                <div className="text-xs font-semibold uppercase text-slate-500">{t("aiMedAlerts")}</div>
                <div className="mt-2 text-3xl font-extrabold font-mono text-amber-600">
                  {anomalies.medium_risk_count}
                </div>
                <div className="mt-1 text-xs text-slate-500">Split-PO / Tariff Drift / Credit Risk</div>
              </CardContent>
            </Card>

            <Card className="border-t-4 border-t-[#059669]">
              <CardContent className="p-5">
                <div className="text-xs font-semibold uppercase text-slate-500">{t("aiExposure")}</div>
                <div className="mt-2 text-2xl font-extrabold font-mono text-[#0F2942]">
                  {formatCurrency(totalExposure)}
                </div>
                <div className="mt-1 text-xs text-slate-500">Protected by automated holds</div>
              </CardContent>
            </Card>
          </div>

          {/* Anomaly Flag Cards */}
          {anomalies.anomalies.length === 0 ? (
            <Card className="border-emerald-200 bg-emerald-50/40">
              <CardContent className="p-8 text-center space-y-2">
                <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
                <div className="font-bold text-emerald-900">{t("aiNoAnomalies")}</div>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {anomalies.anomalies.map((flag) => (
                <Card
                  key={flag.id}
                  className={cn(
                    "border-s-4",
                    flag.severity === "HIGH"
                      ? "border-s-rose-600"
                      : flag.severity === "MEDIUM"
                      ? "border-s-amber-500"
                      : "border-s-slate-400"
                  )}
                >
                  <CardContent className="p-5">
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="space-y-1.5 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge
                            variant={
                              flag.severity === "HIGH"
                                ? "danger"
                                : flag.severity === "MEDIUM"
                                ? "warning"
                                : "neutral"
                            }
                          >
                            {flag.severity} · {flag.risk_score}/100
                          </Badge>
                          <Badge variant="info">{flag.category.replace("_", " ")}</Badge>
                          <span className="font-mono text-xs text-slate-500">
                            {flag.entity_type}: {flag.entity_ref}
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-[#0F2942]">{flag.title}</h3>
                        <p className="text-sm text-slate-600">{flag.explanation}</p>
                        <div className="mt-2 rounded-lg bg-[#EEF3F8] px-3 py-2 text-xs text-[#0F2942] font-medium flex items-center gap-2">
                          <AlertTriangle className="h-3.5 w-3.5 text-[#059669] shrink-0" />
                          <span>
                            <strong>{t("aiRecommendedAction")}:</strong> {flag.recommended_action}
                          </span>
                        </div>
                      </div>
                      <div className="lg:text-end shrink-0">
                        <div className="text-[11px] uppercase font-semibold text-slate-400">Impact</div>
                        <div className="text-lg font-extrabold font-mono text-[#0F2942]">
                          {formatCurrency(flag.amount_impact)}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500 flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#059669] shrink-0" />
            <span>{anomalies.model_notes}</span>
          </div>
        </div>
      )}

      {/* TAB 2: DEMAND FORECAST, CASH-FLOW & INTERACTIVE WHAT-IF */}
      {tab === "forecast" && forecast && (
        <div className="space-y-6">
          {/* Interactive What-If Scenario Simulator */}
          <Card className="border-2 border-[#0F2942]/15 bg-gradient-to-br from-white via-white to-[#EEF3F8]/60">
            <CardHeader className="border-b border-slate-100 pb-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2 text-[#0F2942]">
                    <SlidersHorizontal className="h-5 w-5 text-[#059669]" />
                    {t("aiWhatIfTitle")}
                  </CardTitle>
                  <CardDescription>{t("aiWhatIfDesc")}</CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() => runSimulation(simInput)}
                    disabled={simRunning}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {simRunning ? "..." : t("aiRunSimBtn")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={resetSimulation}>
                    <RotateCcw className="h-3.5 w-3.5" /> {t("aiResetSimBtn")}
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-5 space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-semibold text-slate-700">
                    <span>{t("aiPriceShift")}</span>
                    <span className="font-mono text-[#0F2942]">
                      {simInput.price_shift_pct > 0 ? `+${simInput.price_shift_pct}%` : `${simInput.price_shift_pct}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-20}
                    max={40}
                    step={1}
                    value={simInput.price_shift_pct}
                    onChange={(e) => setSimInput((s) => ({ ...s, price_shift_pct: Number(e.target.value) }))}
                    className="w-full accent-[#059669]"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-semibold text-slate-700">
                    <span>{t("aiLeadDelay")}</span>
                    <span className="font-mono text-[#0F2942]">+{simInput.lead_time_delay_days}d</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={21}
                    step={1}
                    value={simInput.lead_time_delay_days}
                    onChange={(e) => setSimInput((s) => ({ ...s, lead_time_delay_days: Number(e.target.value) }))}
                    className="w-full accent-[#059669]"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-semibold text-slate-700">
                    <span>{t("aiDemandSurge")}</span>
                    <span className="font-mono text-[#0F2942]">
                      {simInput.demand_surge_pct > 0 ? `+${simInput.demand_surge_pct}%` : `${simInput.demand_surge_pct}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-20}
                    max={60}
                    step={5}
                    value={simInput.demand_surge_pct}
                    onChange={(e) => setSimInput((s) => ({ ...s, demand_surge_pct: Number(e.target.value) }))}
                    className="w-full accent-[#059669]"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-semibold text-slate-700">
                    <span>{t("aiCustomerDelay")}</span>
                    <span className="font-mono text-[#0F2942]">+{simInput.customer_delay_days}d</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={45}
                    step={5}
                    value={simInput.customer_delay_days}
                    onChange={(e) => setSimInput((s) => ({ ...s, customer_delay_days: Number(e.target.value) }))}
                    className="w-full accent-[#059669]"
                  />
                </div>
              </div>

              {simResult && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-200">
                  <div className="rounded-xl bg-[#0F2942] text-white p-4">
                    <div className="text-xs text-slate-300 font-medium">{t("aiCashDelta")}</div>
                    <div
                      className={cn(
                        "mt-1 text-xl font-extrabold font-mono",
                        simResult.cash_delta < 0 ? "text-rose-300" : "text-[#10B981]"
                      )}
                    >
                      {simResult.cash_delta >= 0 ? "+" : ""}
                      {formatCurrency(simResult.cash_delta)}
                    </div>
                    <div className="text-[11px] text-slate-300 mt-1">
                      Projected: {formatCurrency(simResult.projected_net_cash_90d)}
                    </div>
                  </div>

                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-4">
                    <div className="text-xs text-amber-800 font-semibold">{t("aiExtraCost")}</div>
                    <div className="mt-1 text-xl font-extrabold font-mono text-amber-900">
                      {simResult.extra_procurement_cost_90d >= 0 ? "+" : ""}
                      {formatCurrency(simResult.extra_procurement_cost_90d)}
                    </div>
                    <div className="text-[11px] text-amber-700 mt-1">Including 19% Algerian TVA</div>
                  </div>

                  <div className="rounded-xl bg-rose-50 border border-rose-200 p-4">
                    <div className="text-xs text-rose-800 font-semibold">{t("aiStockoutRisk")}</div>
                    <div className="mt-1 text-xl font-extrabold font-mono text-rose-700">
                      {simResult.stockout_risk_skus.length}
                    </div>
                    <div className="text-[11px] text-rose-700 mt-1 font-mono truncate">
                      {simResult.stockout_risk_skus.length > 0
                        ? simResult.stockout_risk_skus.join(", ")
                        : "None — stock buffers hold"}
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* 90-Day Cash Flow Buckets */}
          <Card>
            <CardHeader>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <CardTitle>{t("aiCashFlowTitle")}</CardTitle>
                  <CardDescription>
                    90d Net: <strong className="font-mono text-[#0F2942]">{formatCurrency(forecast.net_cash_90d)}</strong>{" "}
                    ({t("aiInflow")}: {formatCurrency(forecast.total_expected_inflow_90d)} · {t("aiOutflow")}:{" "}
                    {formatCurrency(forecast.total_expected_outflow_90d)})
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {forecast.cash_flow_buckets.map((b) => (
                <div key={b.window} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-[#0F2942]">{b.window}</span>
                    <Badge variant={b.net_cash_flow >= 0 ? "success" : "danger"}>
                      {b.net_cash_flow >= 0 ? "+" : ""}
                      {formatCurrency(b.net_cash_flow)}
                    </Badge>
                  </div>
                  <div className="space-y-2 text-xs">
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-slate-600">{t("aiInflow")}</span>
                        <span className="font-mono font-semibold text-emerald-700">
                          {formatCurrency(b.expected_inflow)}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className="h-full bg-[#059669] rounded-full"
                          style={{ width: `${Math.min(100, (b.expected_inflow / maxCashBar) * 100)}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-slate-600">{t("aiOutflow")}</span>
                        <span className="font-mono font-semibold text-[#0F2942]">
                          {formatCurrency(b.expected_outflow)}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className="h-full bg-[#0F2942] rounded-full"
                          style={{ width: `${Math.min(100, (b.expected_outflow / maxCashBar) * 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Predictive Demand & Dynamic Reorder Points Table */}
          <Card>
            <CardHeader>
              <CardTitle>{t("aiDemandTitle")}</CardTitle>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-y border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="text-start px-4 py-3">SKU / Item</th>
                    <th className="text-end px-4 py-3">{t("aiColStock")}</th>
                    <th className="text-end px-4 py-3">{t("aiColDaily")}</th>
                    <th className="text-end px-4 py-3">{t("aiColForecast")}</th>
                    <th className="text-end px-4 py-3">{t("aiColRop")}</th>
                    <th className="text-end px-4 py-3">{t("aiColSuggested")}</th>
                    <th className="text-start px-4 py-3">{t("status")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeDemandList.map((d) => (
                    <tr key={d.item_id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-bold text-[#0F2942]">{d.item_name}</div>
                        <div className="font-mono text-xs text-slate-500">{d.sku}</div>
                      </td>
                      <td className="px-4 py-3 text-end font-mono font-semibold">
                        {d.current_stock.toLocaleString()} {d.unit_of_measure}
                      </td>
                      <td className="px-4 py-3 text-end font-mono text-xs">
                        <div>{d.avg_daily_demand} /d</div>
                        <div className="text-slate-500">Idx {d.seasonal_index}x</div>
                      </td>
                      <td className="px-4 py-3 text-end font-mono text-xs text-slate-700">
                        {d.forecast_30d} / {d.forecast_60d} / {d.forecast_90d}
                      </td>
                      <td className="px-4 py-3 text-end font-mono text-xs">
                        <div className="font-bold text-[#0F2942]">
                          {d.dynamic_reorder_point} {d.unit_of_measure}
                        </div>
                        <div className="text-slate-500">
                          {d.days_of_cover}d cover (LT {d.supplier_lead_time_days}d)
                        </div>
                      </td>
                      <td className="px-4 py-3 text-end font-mono">
                        {d.suggested_order_qty > 0 ? (
                          <div>
                            <div className="font-bold text-[#059669]">
                              +{d.suggested_order_qty} {d.unit_of_measure}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {formatCurrency(d.estimated_order_cost)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={
                            d.risk_level === "CRITICAL"
                              ? "danger"
                              : d.risk_level === "WATCH"
                              ? "warning"
                              : "success"
                          }
                        >
                          {d.risk_level}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Customer Credit Limit Alerts */}
          <Card>
            <CardHeader>
              <CardTitle>{t("aiCreditTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {forecast.credit_alerts.map((ca) => (
                <div key={ca.customer_id} className="rounded-xl border border-slate-200 p-4 space-y-2.5 bg-white">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-[#0F2942] truncate">{ca.customer_name}</span>
                    <Badge
                      variant={
                        ca.utilization_pct >= 80
                          ? "danger"
                          : ca.utilization_pct >= 50
                          ? "warning"
                          : "success"
                      }
                    >
                      {ca.utilization_pct}%
                    </Badge>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={cn(
                        "h-full rounded-full",
                        ca.utilization_pct >= 80
                          ? "bg-rose-500"
                          : ca.utilization_pct >= 50
                          ? "bg-amber-500"
                          : "bg-emerald-500"
                      )}
                      style={{ width: `${Math.min(100, ca.utilization_pct)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-xs font-mono text-slate-600">
                    <span>Open: {formatCurrency(ca.open_receivables)}</span>
                    <span>Cap: {formatCurrency(ca.credit_limit)}</span>
                  </div>
                  <p className="text-xs text-slate-600 bg-slate-50 rounded-lg p-2 border border-slate-100">
                    {ca.recommendation}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 3: OCR ACTIVE LEARNING & SCF SUBLEDGER */}
      {tab === "learning" && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-[#059669]" />
                {t("aiLearningTitle")}
              </CardTitle>
              <CardDescription>{t("aiLearningDesc")}</CardDescription>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-y border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="text-start px-4 py-3">Doc / Field</th>
                    <th className="text-start px-4 py-3">Raw OCR → Learned Correction</th>
                    <th className="text-start px-4 py-3">{t("reviewedBy")}</th>
                    <th className="text-end px-4 py-3">{t("aiTimesApplied")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {corrections.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-mono font-bold text-[#0F2942]">{c.field_name}</div>
                        <div className="text-xs text-slate-500">
                          {c.doc_type} · Doc #{c.ocr_document_id}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 flex-wrap font-mono text-xs">
                          <span className="rounded bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 line-through">
                            {c.raw_value}
                          </span>
                          <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                          <span className="rounded bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 font-bold">
                            {c.corrected_value}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{c.corrected_by}</td>
                      <td className="px-4 py-3 text-end">
                        <Badge variant="success">{c.times_applied}×</Badge>
                      </td>
                    </tr>
                  ))}
                  {corrections.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-400 text-sm">
                        No HITL corrections recorded yet. Edit any field in /ocr-review to train MRIGLA AI.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Auto-Reconciled SCF Subledger Preview */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <BookOpenCheck className="h-5 w-5 text-[#0F2942]" />
                {t("finTabScf")}
              </CardTitle>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-y border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="text-start px-4 py-2.5">Ref / Date</th>
                    <th className="text-start px-4 py-2.5">{t("finScfAccount")}</th>
                    <th className="text-end px-4 py-2.5">{t("finDebit")}</th>
                    <th className="text-end px-4 py-2.5">{t("finCredit")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {journal.slice(0, 12).map((j) => (
                    <tr key={j.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono text-xs">
                        <div className="font-bold text-[#0F2942]">{j.entry_ref}</div>
                        <div className="text-slate-400">{j.entry_date}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-800 text-xs">{j.scf_account}</div>
                        <div className="text-[11px] text-slate-500">{j.description}</div>
                      </td>
                      <td className="px-4 py-2.5 text-end font-mono text-xs font-semibold text-[#0F2942]">
                        {j.debit_amount > 0 ? formatCurrency(j.debit_amount) : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-end font-mono text-xs font-semibold text-[#059669]">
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

      {/* TAB 4: TRAINED SCIKIT-LEARN ML MODELS & HELD-OUT EVALUATION METRICS */}
      {tab === "ml" && mlStatus && (
        <div className="space-y-5">
          <Card className="border-2 border-[#0F2942]/15 bg-gradient-to-r from-[#0F2942] to-[#163B5C] text-white">
            <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#10B981]">
                  <Cpu className="h-3.5 w-3.5" /> {mlStatus.framework.toUpperCase()} · PERSISTED .JOBLIB ARTIFACTS
                </div>
                <h2 className="text-lg font-extrabold">
                  Live Production Machine Learning Ensemble ({mlStatus.models.length} Active Models)
                </h2>
                <p className="text-xs text-slate-300">
                  Evaluated on held-out 80/20 test splits · Last trained:{" "}
                  <span className="font-mono">{new Date(mlStatus.trained_at).toLocaleString()}</span>
                </p>
              </div>
              <Button
                variant="success"
                size="sm"
                onClick={handleRetrainMl}
                disabled={retraining}
                className="shrink-0"
              >
                <RefreshCw className={cn("h-4 w-4", retraining && "animate-spin")} />
                {retraining ? "Training..." : t("retrainMlBtn")}
              </Button>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {mlStatus.models.map((m) => (
              <Card key={m.key} className="border-t-4 border-t-[#059669] flex flex-col justify-between">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="success">{m.status}</Badge>
                    <span className="font-mono text-[11px] text-slate-500">{m.artifact_file}</span>
                  </div>
                  <CardTitle className="text-base text-[#0F2942] mt-2">{m.name}</CardTitle>
                  <CardDescription className="text-xs font-mono text-[#059669] font-semibold">
                    {m.algorithm}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* Held-Out Metrics Grid */}
                  <div className="grid grid-cols-2 gap-2.5">
                    {Object.entries(m.metrics)
                      .filter(([k]) => !k.endsWith("_samples"))
                      .map(([k, val]) => (
                        <div key={k} className="rounded-xl bg-[#EEF3F8] border border-slate-200 p-2.5">
                          <div className="text-[10px] font-bold uppercase text-slate-500">
                            {k.replace(/_/g, " ")}
                          </div>
                          <div className="text-lg font-extrabold font-mono text-[#0F2942] mt-0.5">
                            {k.includes("pct") ? `${val}%` : val}
                          </div>
                        </div>
                      ))}
                  </div>

                  <div className="text-xs text-slate-600 bg-slate-50 rounded-lg p-2.5 border border-slate-200">
                    <div className="font-semibold text-slate-800 mb-0.5">Benchmark Dataset</div>
                    <div>{m.dataset_profile}</div>
                    {m.metrics.train_samples && (
                      <div className="font-mono text-[11px] text-slate-500 mt-1">
                        Train: {m.metrics.train_samples} · Held-out Test: {m.metrics.test_samples}
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-500 mb-1.5">Input Features</div>
                    <div className="flex flex-wrap gap-1">
                      {m.features.map((feat) => (
                        <span
                          key={feat}
                          className="rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-700"
                        >
                          {feat}
                        </span>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
