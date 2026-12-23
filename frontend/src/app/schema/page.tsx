"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Factory,
  FlaskConical,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TableProperties,
  Trash2,
} from "lucide-react";
import { api } from "@/lib/api";
import { useLanguage } from "@/context/LanguageContext";
import {
  CompanyProfile,
  CustomFieldDefinition,
  CustomFieldEntity,
  CustomFieldType,
  QCWorkflowStage,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "@/components/ui/primitives";

const ENTITIES: Array<{ key: CustomFieldEntity; label: string }> = [
  { key: "ITEM", label: "Items / Materials" },
  { key: "SUPPLIER", label: "Suppliers" },
  { key: "STOCK_BATCH", label: "Stock Batches" },
  { key: "PURCHASE_ORDER", label: "Purchase Orders" },
  { key: "CUSTOMER", label: "Customers (AR)" },
  { key: "WAREHOUSE", label: "Warehouses" },
];

const ALL_ROLES = ["ADMIN", "DEPARTMENT_HEAD", "PROCUREMENT", "QUALITY_LAB", "FINANCE"];

export default function SchemaStudioPage() {
  const { t } = useLanguage();
  const [profile, setProfile] = useState<CompanyProfile | null>(null);
  const [fields, setFields] = useState<CustomFieldDefinition[]>([]);
  const [stages, setStages] = useState<QCWorkflowStage[]>([]);
  const [studioMode, setStudioMode] = useState<"fields" | "stages">("fields");
  const [activeEntity, setActiveEntity] = useState<CustomFieldEntity>("ITEM");
  const [replaceOnPreset, setReplaceOnPreset] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; msg: string } | null>(null);

  // Add QC Stage Form
  const [showAddStage, setShowAddStage] = useState(false);
  const [stageCode, setStageCode] = useState("");
  const [stageName, setStageName] = useState("");
  const [stageOrder, setStageOrder] = useState("4");
  const [stageCategory, setStageCategory] = useState("SEMI_FINISHED");
  const [stageAutoQuar, setStageAutoQuar] = useState(true);
  const [stageParamsCsv, setStageParamsCsv] = useState("ph, moisture, purity");
  const [stageRoles, setStageRoles] = useState<string[]>(["ADMIN", "QUALITY_LAB"]);
  const [stageDesc, setStageDesc] = useState("");

  // Add Field Form
  const [showAdd, setShowAdd] = useState(false);
  const [fieldKey, setFieldKey] = useState("");
  const [label, setLabel] = useState("");
  const [fieldType, setFieldType] = useState<CustomFieldType>("TEXT");
  const [optionsCsv, setOptionsCsv] = useState("");
  const [unit, setUnit] = useState("");
  const [isRequired, setIsRequired] = useState(false);
  const [showInTable, setShowInTable] = useState(true);
  const [allowedRoles, setAllowedRoles] = useState<string[]>(["ADMIN", "DEPARTMENT_HEAD"]);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [prof, flist, stList] = await Promise.all([
        api.getCompanyProfile(),
        api.listCustomFields(undefined, true),
        api.listQcStages(true),
      ]);
      setProfile(prof);
      setFields(flist);
      setStages(stList);
    } catch (e) {
      setBanner({ type: "err", msg: e instanceof Error ? e.message : "Failed to load schema" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const entityFields = useMemo(
    () => fields.filter((f) => f.entity_type === activeEntity),
    [fields, activeEntity]
  );

  const toggleRole = (role: string) => {
    if (role === "ADMIN") return; // ADMIN always has edit privilege
    setAllowedRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  };

  const handleApplyPreset = async (presetKey: string) => {
    setBusy(true);
    setBanner(null);
    try {
      await api.applyIndustryPreset(presetKey, replaceOnPreset);
      await loadAll();
      setBanner({
        type: "ok",
        msg: `Applied industry template '${presetKey}' across MRIGLA ERP tables.`,
      });
    } catch (e) {
      setBanner({ type: "err", msg: e instanceof Error ? e.message : "Preset apply failed" });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateField = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const normalizedKey = fieldKey
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, "_")
        .replace(/^_+/, "");
      const opts =
        fieldType === "SELECT"
          ? optionsCsv
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : [];
      await api.createCustomField({
        entity_type: activeEntity,
        field_key: normalizedKey,
        label: label.trim(),
        field_type: fieldType,
        options: opts,
        unit: unit.trim() || undefined,
        is_required: isRequired,
        show_in_table: showInTable,
        allowed_edit_roles: allowedRoles,
        display_order: entityFields.length + 1,
      });
      setShowAdd(false);
      setFieldKey("");
      setLabel("");
      setOptionsCsv("");
      setUnit("");
      setIsRequired(false);
      setShowInTable(true);
      setAllowedRoles(["ADMIN", "DEPARTMENT_HEAD"]);
      await loadAll();
      setBanner({ type: "ok", msg: `Added attribute '${label.trim()}' to ${activeEntity} table.` });
    } catch (err) {
      setBanner({ type: "err", msg: err instanceof Error ? err.message : "Failed to create field" });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleTableCol = async (f: CustomFieldDefinition) => {
    await api.updateCustomField(f.id, { show_in_table: !f.show_in_table });
    await loadAll();
  };

  const handleToggleActive = async (f: CustomFieldDefinition) => {
    await api.updateCustomField(f.id, { is_active: !f.is_active });
    await loadAll();
  };

  const handleDelete = async (f: CustomFieldDefinition) => {
    await api.deleteCustomField(f.id);
    await loadAll();
    setBanner({ type: "ok", msg: `Deleted attribute '${f.label}'.` });
  };

  const toggleStageRole = (role: string) => {
    if (role === "ADMIN") return;
    setStageRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  };

  const handleCreateStage = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const normalized = stageCode
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_]+/g, "_")
        .replace(/^_+/, "");
      await api.createQcStage({
        stage_code: normalized,
        stage_name: stageName.trim(),
        stage_order: parseInt(stageOrder, 10) || stages.length + 1,
        applies_to_category: stageCategory,
        auto_quarantine: stageAutoQuar,
        requires_lab_test: true,
        allowed_signoff_roles: stageRoles,
        required_parameters: stageParamsCsv
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean),
        description: stageDesc.trim() || undefined,
      });
      setShowAddStage(false);
      setStageCode("");
      setStageName("");
      setStageDesc("");
      await loadAll();
      setBanner({ type: "ok", msg: `Added QC workflow stage '${stageName.trim()}'.` });
    } catch (err) {
      setBanner({ type: "err", msg: err instanceof Error ? err.message : "Failed to create QC stage" });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStageQuarantine = async (st: QCWorkflowStage) => {
    await api.updateQcStage(st.id, { auto_quarantine: !st.auto_quarantine });
    await loadAll();
  };

  const handleDeleteStage = async (st: QCWorkflowStage) => {
    await api.deleteQcStage(st.id);
    await loadAll();
    setBanner({ type: "ok", msg: `Deleted QC stage '${st.stage_name}'.` });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#0F2942] px-3 py-1 text-[11px] font-bold text-white mb-2">
            <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" />
            ADMIN ONLY · MULTI-INDUSTRY SCHEMA STUDIO
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F2942]">{t("schemaTitle")}</h1>
          <p className="text-sm text-slate-500 mt-0.5">{t("schemaSubtitle")}</p>
        </div>
        <Button variant="outline" size="sm" onClick={loadAll} disabled={loading}>
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> {t("refresh")}
        </Button>
      </div>

      {banner && (
        <div
          className={cn(
            "rounded-xl border px-4 py-3 text-sm font-medium flex items-center gap-2",
            banner.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          )}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {banner.msg}
        </div>
      )}

      {/* One-Click Multi-Industry Presets */}
      {profile && (
        <Card>
          <CardHeader className="border-b border-slate-100">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-[#0F2942]">
                  <Factory className="h-5 w-5 text-[#059669]" />
                  {t("schemaPresetsTitle")}
                </CardTitle>
                <CardDescription>{t("schemaPresetsDesc")}</CardDescription>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={replaceOnPreset}
                  onChange={(e) => setReplaceOnPreset(e.target.checked)}
                  className="accent-[#059669]"
                />
                {t("schemaReplaceToggle")}
              </label>
            </div>
          </CardHeader>
          <CardContent className="p-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {profile.presets.map((preset) => {
              const isActive = profile.industry_profile === preset.key;
              return (
                <div
                  key={preset.key}
                  className={cn(
                    "rounded-xl border p-4 flex flex-col justify-between gap-3 transition-all",
                    isActive
                      ? "border-[#059669] bg-emerald-50/40 ring-2 ring-[#059669]/15"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  )}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant={isActive ? "success" : "info"}>{preset.badge}</Badge>
                      {isActive && (
                        <span className="text-[10px] font-bold uppercase text-[#059669]">
                          {t("schemaActiveBadge")}
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-[#0F2942]">{preset.name}</h3>
                    <p className="text-xs text-slate-500 leading-relaxed">{preset.description}</p>
                    <div className="space-y-1 pt-1">
                      {preset.sample_fields.map((sf) => (
                        <div key={sf} className="text-[11px] font-mono text-slate-600 truncate">
                          • {sf}
                        </div>
                      ))}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant={isActive ? "outline" : "default"}
                    disabled={busy}
                    onClick={() => handleApplyPreset(preset.key)}
                    className="w-full"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> {t("schemaApplyBtn")} ({preset.field_count})
                  </Button>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Studio Mode Switcher: Table Attributes vs QC & Production Stages */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setStudioMode("fields")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all",
            studioMode === "fields"
              ? "bg-[#0F2942] text-white shadow-sm"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-[#EEF3F8]"
          )}
        >
          <TableProperties className={cn("h-4 w-4", studioMode === "fields" ? "text-[#10B981]" : "text-slate-400")} />
          {t("schemaModeFields")} ({fields.filter((f) => f.is_active).length})
        </button>
        <button
          type="button"
          onClick={() => setStudioMode("stages")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all",
            studioMode === "stages"
              ? "bg-[#0F2942] text-white shadow-sm"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-[#EEF3F8]"
          )}
        >
          <FlaskConical className={cn("h-4 w-4", studioMode === "stages" ? "text-[#10B981]" : "text-slate-400")} />
          {t("schemaModeStages")} ({stages.filter((s) => s.is_active).length})
        </button>
      </div>

      {studioMode === "stages" ? (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setShowAddStage((v) => !v)}>
              <Plus className="h-4 w-4" /> {t("qcStageAddBtn")}
            </Button>
          </div>

          {showAddStage && (
            <Card className="border-2 border-[#059669]/25">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <FlaskConical className="h-4 w-4 text-[#059669]" />
                  {t("qcStageAddBtn")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateStage} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <div className="md:col-span-2">
                      <label className="text-xs font-semibold text-slate-600">Stage Display Name</label>
                      <Input
                        value={stageName}
                        onChange={(e) => {
                          setStageName(e.target.value);
                          if (!stageCode) {
                            setStageCode(
                              e.target.value
                                .toUpperCase()
                                .replace(/[^A-Z0-9]+/g, "_")
                                .replace(/^_+|_+$/g, "")
                            );
                          }
                        }}
                        placeholder="e.g. 2b. Blister & Sterility IPC"
                        required
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-600">Stage Code (UPPER_SNAKE)</label>
                      <Input value={stageCode} onChange={(e) => setStageCode(e.target.value)} placeholder="STERILITY_IPC" required />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-600">Order / Sequence</label>
                      <Input type="number" min={1} value={stageOrder} onChange={(e) => setStageOrder(e.target.value)} />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-600">Target Item Category</label>
                      <select
                        value={stageCategory}
                        onChange={(e) => setStageCategory(e.target.value)}
                        className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                      >
                        <option value="RAW_MATERIAL">RAW_MATERIAL</option>
                        <option value="SEMI_FINISHED">SEMI_FINISHED</option>
                        <option value="PACKAGING">PACKAGING</option>
                        <option value="FINISHED_GOOD">FINISHED_GOOD</option>
                        <option value="ANY">ANY</option>
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <label className="text-xs font-semibold text-slate-600">{t("qcStageParams")}</label>
                      <Input value={stageParamsCsv} onChange={(e) => setStageParamsCsv(e.target.value)} placeholder="assay, dissolution, sterility, ph" />
                    </div>
                    <div className="flex items-end pb-1">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={stageAutoQuar}
                          onChange={(e) => setStageAutoQuar(e.target.checked)}
                          className="accent-[#059669]"
                        />
                        {t("qcStageAutoQuar")}
                      </label>
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
                    <div className="text-xs font-bold text-[#0F2942] flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5 text-[#059669]" />
                      {t("qcStageSignoffRoles")}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {ALL_ROLES.map((role) => {
                        const checked = stageRoles.includes(role);
                        return (
                          <label
                            key={role}
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer",
                              checked ? "border-[#0F2942] bg-[#0F2942] text-white" : "border-slate-200 bg-white text-slate-600"
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={role === "ADMIN"}
                              onChange={() => toggleStageRole(role)}
                              className="accent-[#10B981]"
                            />
                            {role}
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" onClick={() => setShowAddStage(false)}>
                      {t("cancel")}
                    </Button>
                    <Button type="submit" disabled={busy}>
                      {t("save")}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="text-start px-4 py-3">{t("stageOrderCol")}</th>
                    <th className="text-start px-4 py-3">{t("stageCatMetricsCol")}</th>
                    <th className="text-start px-4 py-3">{t("qcStageSignoffRoles")}</th>
                    <th className="text-start px-4 py-3">{t("stageQuarPolicyCol")}</th>
                    <th className="text-end px-4 py-3">{t("actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stages.map((st) => (
                    <tr key={st.id} className={cn("hover:bg-slate-50", !st.is_active && "opacity-50")}>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#0F2942] text-white text-xs font-bold">
                            {st.stage_order}
                          </span>
                          <div>
                            <div className="font-bold text-[#0F2942]">{st.stage_name}</div>
                            <div className="font-mono text-xs text-slate-500">{st.stage_code}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <Badge variant="info">{st.applies_to_category}</Badge>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {(st.required_parameters || []).map((p) => (
                            <span key={p} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                              {p}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap gap-1">
                          {(st.allowed_signoff_roles || []).map((r) => (
                            <span key={r} className="rounded-md bg-[#EEF3F8] border border-slate-200 px-1.5 py-0.5 text-[10px] font-mono font-bold text-[#0F2942]">
                              {r}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <Badge variant={st.auto_quarantine ? "warning" : "success"}>
                          {st.auto_quarantine ? t("stageAutoQuarBadge") : t("stageDirectMainBadge")}
                        </Badge>
                      </td>
                      <td className="px-4 py-3.5 text-end">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button size="sm" variant="outline" onClick={() => handleToggleStageQuarantine(st)}>
                            {st.auto_quarantine ? "Unlock" : "Auto-Lock"}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => handleDeleteStage(st)}>
                            <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : (
      <>
      {/* Entity Table Selector & Add Field Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap gap-2">
          {ENTITIES.map((ent) => {
            const count = fields.filter((f) => f.entity_type === ent.key && f.is_active).length;
            const active = activeEntity === ent.key;
            return (
              <button
                key={ent.key}
                type="button"
                onClick={() => setActiveEntity(ent.key)}
                className={cn(
                  "inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition-all",
                  active
                    ? "bg-[#0F2942] text-white shadow-sm"
                    : "bg-white text-slate-600 border border-slate-200 hover:bg-[#EEF3F8]"
                )}
              >
                <TableProperties className={cn("h-4 w-4", active ? "text-[#10B981]" : "text-slate-400")} />
                {t(`ent_${ent.key}`)}
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-bold",
                    active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <Button size="sm" onClick={() => setShowAdd((v) => !v)}>
          <Plus className="h-4 w-4" /> {t("schemaAddFieldBtn")}
        </Button>
      </div>

      {/* Create Custom Attribute Form */}
      {showAdd && (
        <Card className="border-2 border-[#059669]/25">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers className="h-4 w-4 text-[#059669]" />
              {t("schemaAddFieldBtn")} — <span className="font-mono text-[#059669]">{activeEntity}</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateField} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-600">{t("schemaFieldLabel")}</label>
                  <Input
                    value={label}
                    onChange={(e) => {
                      setLabel(e.target.value);
                      if (!fieldKey) {
                        setFieldKey(
                          e.target.value
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/g, "_")
                            .replace(/^_+|_+$/g, "")
                        );
                      }
                    }}
                    placeholder="e.g. AMM Registration #"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">{t("schemaFieldKey")}</label>
                  <Input
                    value={fieldKey}
                    onChange={(e) => setFieldKey(e.target.value)}
                    placeholder="amm_registration"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">{t("schemaFieldType")}</label>
                  <select
                    value={fieldType}
                    onChange={(e) => setFieldType(e.target.value as CustomFieldType)}
                    className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="TEXT">TEXT</option>
                    <option value="NUMBER">NUMBER</option>
                    <option value="SELECT">SELECT (Dropdown)</option>
                    <option value="BOOLEAN">BOOLEAN (Yes/No)</option>
                    <option value="DATE">DATE</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">{t("schemaFieldUnit")}</label>
                  <Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="°C, %, mg..." />
                </div>
              </div>

              {fieldType === "SELECT" && (
                <div>
                  <label className="text-xs font-semibold text-slate-600">{t("schemaFieldOptions")}</label>
                  <Input
                    value={optionsCsv}
                    onChange={(e) => setOptionsCsv(e.target.value)}
                    placeholder="Grade A Sterile, Grade B, Cold Chain 2-8°C"
                    required
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-6 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showInTable}
                    onChange={(e) => setShowInTable(e.target.checked)}
                    className="accent-[#059669]"
                  />
                  {t("schemaShowTable")}
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isRequired}
                    onChange={(e) => setIsRequired(e.target.checked)}
                    className="accent-[#059669]"
                  />
                  Required Field
                </label>
              </div>

              {/* Field-Level RBAC Role Selector */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
                <div className="text-xs font-bold text-[#0F2942] flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-[#059669]" />
                  {t("schemaAllowedRoles")}
                </div>
                <div className="flex flex-wrap gap-2">
                  {ALL_ROLES.map((role) => {
                    const checked = allowedRoles.includes(role);
                    return (
                      <label
                        key={role}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer",
                          checked
                            ? "border-[#0F2942] bg-[#0F2942] text-white"
                            : "border-slate-200 bg-white text-slate-600"
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={role === "ADMIN"}
                          onChange={() => toggleRole(role)}
                          className="accent-[#10B981]"
                        />
                        {role}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowAdd(false)}>
                  {t("cancel")}
                </Button>
                <Button type="submit" disabled={busy}>
                  {t("schemaCreateFieldBtn")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Existing Custom Attributes Table */}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="text-start px-4 py-3">{t("schemaFieldLabel")}</th>
                <th className="text-start px-4 py-3">{t("schemaFieldType")}</th>
                <th className="text-start px-4 py-3">{t("schemaAllowedRoles")}</th>
                <th className="text-start px-4 py-3">{t("status")}</th>
                <th className="text-end px-4 py-3">{t("actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {entityFields.map((f) => (
                <tr key={f.id} className={cn("hover:bg-slate-50", !f.is_active && "opacity-50")}>
                  <td className="px-4 py-3.5">
                    <div className="font-bold text-[#0F2942]">
                      {f.label} {f.unit && <span className="text-xs text-slate-400">({f.unit})</span>}
                    </div>
                    <div className="font-mono text-xs text-slate-500">
                      {f.entity_type}.{f.field_key}
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <Badge variant="info">{f.field_type}</Badge>
                    {f.options && f.options.length > 0 && (
                      <div className="text-[11px] text-slate-500 mt-1 max-w-xs truncate">
                        {f.options.join(" · ")}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex flex-wrap gap-1">
                      {(f.allowed_edit_roles || []).map((r) => (
                        <span
                          key={r}
                          className="rounded-md bg-[#EEF3F8] border border-slate-200 px-1.5 py-0.5 text-[10px] font-mono font-bold text-[#0F2942]"
                        >
                          {r}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-1.5">
                      <Badge variant={f.is_active ? "success" : "neutral"}>
                        {f.is_active ? "ACTIVE" : "DISABLED"}
                      </Badge>
                      {f.show_in_table && <Badge variant="neutral">COL</Badge>}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-end">
                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleToggleTableCol(f)}
                        title="Toggle table column visibility"
                      >
                        {f.show_in_table ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => handleToggleActive(f)}>
                        {f.is_active ? t("deactivateBtn") : t("reactivateBtn")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => handleDelete(f)}>
                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {entityFields.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400 text-sm">
                    No custom attributes defined for {activeEntity} yet. Click &quot;{t("schemaAddFieldBtn")}&quot; or apply an Industry Template above.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      </>
      )}
    </div>
  );
}
