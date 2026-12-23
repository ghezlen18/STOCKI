"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  Code2,
  FileText,
  FlaskConical,
  Loader2,
  RotateCw,
  ShieldAlert,
  XCircle,
  ZoomIn,
  ZoomOut,
  Save,
} from "lucide-react";
import { api, DOC_TYPE_LABELS } from "@/lib/api";
import { useLanguage } from "@/context/LanguageContext";
import { ExtractedDocData, OCRDocument, PurchaseOrder } from "@/lib/types";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export function SplitScreenOCRReview() {
  const searchParams = useSearchParams();
  const initialDocId = searchParams.get("docId");
  const { t } = useLanguage();

  const [docs, setDocs] = useState<OCRDocument[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [filter, setFilter] = useState<"ALL" | "NEEDS_REVIEW">("ALL");
  const [selectedId, setSelectedId] = useState<number | null>(
    initialDocId ? Number(initialDocId) : null
  );

  // Editable right-pane state
  const [formJson, setFormJson] = useState<ExtractedDocData>({});
  const [rawJsonMode, setRawJsonMode] = useState(false);
  const [rawJsonText, setRawJsonText] = useState("");
  const [linkedPoId, setLinkedPoId] = useState<string>("");
  const [reviewedBy, setReviewedBy] = useState("QA & AP Reviewer");
  const [reviewNotes, setReviewNotes] = useState("");
  const [forceOverride, setForceOverride] = useState(false);

  // Left-pane viewer controls
  const [zoom, setZoom] = useState(100);
  const [rotation, setRotation] = useState(0);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; msg: string } | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [docList, poList] = await Promise.all([api.listDocuments(), api.listPOs()]);
      setDocs(docList);
      setPos(poList);
      if (!selectedId && docList.length > 0) {
        const firstReview = docList.find((d) => d.status === "NEEDS_REVIEW") || docList[0];
        setSelectedId(firstReview.id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visibleDocs = useMemo(() => {
    if (filter === "NEEDS_REVIEW") return docs.filter((d) => d.status === "NEEDS_REVIEW");
    return docs;
  }, [docs, filter]);

  const activeDoc = useMemo(
    () => docs.find((d) => d.id === selectedId) || visibleDocs[0] || null,
    [docs, selectedId, visibleDocs]
  );

  useEffect(() => {
    if (!activeDoc) return;
    const cloned = JSON.parse(JSON.stringify(activeDoc.extracted_json || {}));
    setFormJson(cloned);
    setRawJsonText(JSON.stringify(cloned, null, 2));
    setLinkedPoId(activeDoc.po_id ? String(activeDoc.po_id) : "");
    setReviewNotes(activeDoc.review_notes || "");
    setForceOverride(false);
    setZoom(100);
    setRotation(0);
    setFeedback(null);
  }, [activeDoc]);

  const updateField = (key: string, value: unknown) => {
    setFormJson((prev) => {
      const next = { ...prev, [key]: value };
      setRawJsonText(JSON.stringify(next, null, 2));
      return next;
    });
  };

  const updateLineItem = (idx: number, field: string, value: string | number) => {
    setFormJson((prev) => {
      const items = [...(prev.line_items || [])];
      items[idx] = { ...items[idx], [field]: value };
      const subtotal = Number(
        items.reduce((acc, it) => acc + Number(it.quantity || 0) * Number(it.unit_price || 0), 0).toFixed(2)
      );
      const tax = Number((subtotal * 0.19).toFixed(2));
      const next = {
        ...prev,
        line_items: items,
        subtotal_amount: subtotal,
        tax_amount: tax,
        total_amount: Number((subtotal + tax).toFixed(2)),
      };
      setRawJsonText(JSON.stringify(next, null, 2));
      return next;
    });
  };

  const updateCoaMetric = (metricKey: string, val: string) => {
    setFormJson((prev) => {
      const metrics = { ...(prev.coa_metrics || {}) };
      const num = parseFloat(val);
      if (!Number.isNaN(num)) {
        metrics[metricKey] = num;
      } else {
        delete metrics[metricKey];
      }
      const next = { ...prev, coa_metrics: metrics };
      setRawJsonText(JSON.stringify(next, null, 2));
      return next;
    });
  };

  const handleSubmitReview = async (action: "APPROVE" | "REJECT") => {
    if (!activeDoc) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      let payloadJson = formJson;
      if (rawJsonMode) {
        payloadJson = JSON.parse(rawJsonText);
      }
      const updated = await api.reviewDocument(activeDoc.id, {
        action,
        extracted_json: payloadJson,
        po_id: linkedPoId ? Number(linkedPoId) : null,
        reviewed_by: reviewedBy,
        review_notes: reviewNotes,
        force_override_discrepancy: forceOverride,
      });
      setDocs((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      setFeedback({
        type: "ok",
        msg:
          action === "REJECT"
            ? "Document rejected and logged."
            : `Re-evaluated by Rules Engine → ${updated.rule_evaluation_json?.routing_decision || updated.status}`,
      });
    } catch (e) {
      setFeedback({
        type: "err",
        msg: e instanceof Error ? e.message : "Failed to submit review",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const needsReviewCount = docs.filter((d) => d.status === "NEEDS_REVIEW").length;

  return (
    <div className="space-y-4">
      {/* Top Bar & Queue Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {t("hitlTitle")}
          </h1>
          <p className="text-sm text-slate-500">
            {t("hitlSubtitle")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant={filter === "NEEDS_REVIEW" ? "default" : "outline"}
            size="sm"
            onClick={() => setFilter("NEEDS_REVIEW")}
          >
            {t("needsReviewTab")} ({needsReviewCount})
          </Button>
          <Button
            variant={filter === "ALL" ? "default" : "outline"}
            size="sm"
            onClick={() => setFilter("ALL")}
          >
            {t("allDocsTab")} ({docs.length})
          </Button>
        </div>
      </div>

      {/* Horizontal Document Strip */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {visibleDocs.map((doc) => {
          const active = activeDoc?.id === doc.id;
          return (
            <button
              key={doc.id}
              type="button"
              onClick={() => setSelectedId(doc.id)}
              className={cn(
                "shrink-0 rounded-xl border px-3.5 py-2.5 text-left transition-all min-w-[220px]",
                active
                  ? "border-blue-600 bg-blue-50/70 ring-2 ring-blue-500/20"
                  : "border-slate-200 bg-white hover:border-slate-300"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-xs text-slate-900 truncate">
                  {doc.extracted_json?.document_number || doc.original_filename}
                </span>
                <Badge
                  variant={
                    doc.status === "APPROVED"
                      ? "success"
                      : doc.status === "NEEDS_REVIEW"
                      ? "warning"
                      : doc.status === "REJECTED"
                      ? "danger"
                      : "info"
                  }
                >
                  {doc.status.replace("_", " ")}
                </Badge>
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                <span>{DOC_TYPE_LABELS[doc.doc_type]}</span>
                <span className="font-mono">{Math.round(doc.confidence_score * 100)}%</span>
              </div>
            </button>
          );
        })}
      </div>

      {loading && !activeDoc ? (
        <div className="h-[520px] rounded-xl border border-slate-200 bg-white animate-pulse" />
      ) : !activeDoc ? (
        <Card>
          <CardContent className="p-10 text-center text-slate-500">
            No documents match this filter.
          </CardContent>
        </Card>
      ) : (
        /* Split-Screen Layout */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT PANE: Original Document Viewer */}
          <Card className="xl:col-span-6 overflow-hidden">
            <CardHeader className="border-b border-slate-100 flex flex-row items-center justify-between py-3 px-4">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="h-4 w-4 text-blue-600 shrink-0" />
                <span className="text-sm font-semibold text-slate-800 truncate">
                  {activeDoc.original_filename}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setZoom((z) => Math.max(50, z - 15))}
                  title="Zoom out"
                >
                  <ZoomOut className="h-4 w-4" />
                </Button>
                <span className="text-xs font-mono w-10 text-center text-slate-600">{zoom}%</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setZoom((z) => Math.min(200, z + 15))}
                  title="Zoom in"
                >
                  <ZoomIn className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  title="Rotate 90°"
                >
                  <RotateCw className="h-4 w-4" />
                </Button>
              </div>
            </CardHeader>

            <div className="h-[640px] bg-slate-900/95 overflow-auto flex items-start justify-center p-4">
              {activeDoc.mime_type.startsWith("image/") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={api.getDocumentFileUrl(activeDoc.id)}
                  alt={activeDoc.original_filename}
                  style={{
                    width: `${zoom}%`,
                    transform: `rotate(${rotation}deg)`,
                    transformOrigin: "top center",
                  }}
                  className="max-w-none rounded shadow-lg transition-transform bg-white"
                />
              ) : activeDoc.mime_type === "application/pdf" ? (
                <iframe
                  src={api.getDocumentFileUrl(activeDoc.id)}
                  title={activeDoc.original_filename}
                  className="w-full h-full rounded bg-white"
                />
              ) : (
                <div className="w-full rounded-lg bg-white p-6 text-slate-800 font-mono text-xs whitespace-pre-wrap">
                  <div className="text-slate-400 mb-2 uppercase font-sans font-semibold text-[11px]">
                    Raw Text Preview ({activeDoc.mime_type})
                  </div>
                  {activeDoc.extracted_json?.raw_text_excerpt || "Document stored on server."}
                </div>
              )}
            </div>
          </Card>

          {/* RIGHT PANE: Editable Extracted JSON & Rule Engine Diagnostics */}
          <Card className="xl:col-span-6">
            <CardHeader className="border-b border-slate-100 py-3 px-5 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 flex-wrap">
                  {t("extractedFieldsTitle")}
                  <Badge
                    variant={
                      activeDoc.confidence_score >= 0.85 ? "success" : "warning"
                    }
                  >
                    {Math.round(activeDoc.confidence_score * 100)}% {t("ocrConfidence")}
                  </Badge>
                  <Badge variant="info">{activeDoc.ocr_provider}</Badge>
                </CardTitle>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRawJsonMode((m) => !m)}
              >
                <Code2 className="h-3.5 w-3.5" />
                {rawJsonMode ? t("formViewBtn") : t("rawJsonBtn")}
              </Button>
            </CardHeader>

            <CardContent className="p-5 space-y-4 max-h-[640px] overflow-y-auto">
              {/* Active Learning Banner */}
              {((activeDoc.rule_evaluation_json?.learned_corrections_applied?.length ?? 0) > 0 ||
                (activeDoc.rule_evaluation_json?.learned_corrections_recorded ?? 0) > 0) && (
                <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
                    <BrainCircuit className="h-4 w-4 text-emerald-600 shrink-0" />
                    {t("learnedAppliedBanner")}
                  </div>
                  {(activeDoc.rule_evaluation_json?.learned_corrections_applied || []).map((note, idx) => (
                    <div key={idx} className="text-xs text-emerald-800">
                      • {note}
                    </div>
                  ))}
                  {(activeDoc.rule_evaluation_json?.learned_corrections_recorded ?? 0) > 0 && (
                    <div className="text-xs text-emerald-800">
                      • Recorded {activeDoc.rule_evaluation_json.learned_corrections_recorded} new HITL field rule(s) into Active Learning memory.
                    </div>
                  )}
                </div>
              )}

              {/* Rule Evaluation Diagnostics */}
              {(activeDoc.rule_evaluation_json?.quality_gate?.violations?.length ||
                activeDoc.rule_evaluation_json?.three_way_match?.discrepancies?.length ||
                activeDoc.rule_evaluation_json?.confidence_ok === false) && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-900 uppercase">
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    {t("rulesFindingsTitle")}
                  </div>
                  {activeDoc.rule_evaluation_json?.confidence_ok === false && (
                    <div className="text-xs text-amber-900">
                      • OCR confidence ({Math.round(activeDoc.confidence_score * 100)}%) is below auto-approval threshold.
                    </div>
                  )}
                  {(activeDoc.rule_evaluation_json?.three_way_match?.discrepancies || []).map((d, i) => (
                    <div key={i} className="text-xs text-rose-800 font-medium">
                      • 3-Way Match: {d.field} expected <strong>{d.expected}</strong>, extracted{" "}
                      <strong>{d.actual}</strong> ({d.variance_pct}% variance)
                    </div>
                  ))}
                  {(activeDoc.rule_evaluation_json?.quality_gate?.violations || []).map((v, i) => (
                    <div key={i} className="text-xs text-rose-800 font-medium flex items-center gap-1.5">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                      Quality Gate: {v.parameter.toUpperCase()} measured <strong>{v.measured}</strong> (allowed: {v.min ?? "—"} to {v.max ?? "—"}) → Auto-routed to BLOCKING ZONE
                    </div>
                  ))}
                </div>
              )}

              {feedback && (
                <div
                  className={cn(
                    "rounded-lg border p-3 text-sm font-medium flex items-center gap-2",
                    feedback.type === "ok"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-rose-200 bg-rose-50 text-rose-800"
                  )}
                >
                  {feedback.type === "ok" ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0" />
                  )}
                  {feedback.msg}
                </div>
              )}

              {rawJsonMode ? (
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Editable JSON Payload</label>
                  <textarea
                    value={rawJsonText}
                    onChange={(e) => setRawJsonText(e.target.value)}
                    rows={18}
                    className="w-full rounded-lg border border-slate-300 bg-slate-950 text-emerald-300 font-mono text-xs p-3 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              ) : (
                <>
                  {/* Header Fields Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-slate-600">{t("documentNumber")}</label>
                      <Input
                        value={String(formJson.document_number || "")}
                        onChange={(e) => updateField("document_number", e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-600">{t("linkedPo")}</label>
                      <select
                        value={linkedPoId}
                        onChange={(e) => {
                          setLinkedPoId(e.target.value);
                          const po = pos.find((p) => String(p.id) === e.target.value);
                          if (po) updateField("po_number", po.po_number);
                        }}
                        className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                      >
                        <option value="">{t("unlinked")}</option>
                        {pos.map((po) => (
                          <option key={po.id} value={po.id}>
                            {po.po_number} ({po.supplier?.name})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-600">{t("lotBatchNumber")}</label>
                      <Input
                        value={String(formJson.lot_number || "")}
                        onChange={(e) => updateField("lot_number", e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-600">{t("fefoExpiryDate")}</label>
                      <Input
                        type="date"
                        value={String(formJson.expiry_date || "")}
                        onChange={(e) => updateField("expiry_date", e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Line Items Editor */}
                  <div className="space-y-2">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      {t("extractedLinesTitle")}
                    </div>
                    <div className="rounded-lg border border-slate-200 overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="text-start p-2">SKU</th>
                            <th className="text-start p-2">{t("quantity")}</th>
                            <th className="text-start p-2">{t("unitPrice")}</th>
                            <th className="text-end p-2">{t("lineTotal")}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(formJson.line_items || []).map((li, idx) => (
                            <tr key={idx}>
                              <td className="p-2 font-mono font-semibold text-slate-800">{li.sku}</td>
                              <td className="p-2 w-28">
                                <Input
                                  type="number"
                                  step="0.01"
                                  value={li.quantity}
                                  onChange={(e) => updateLineItem(idx, "quantity", parseFloat(e.target.value) || 0)}
                                  className="h-8 text-xs"
                                />
                              </td>
                              <td className="p-2 w-28">
                                <Input
                                  type="number"
                                  step="0.01"
                                  value={li.unit_price}
                                  onChange={(e) => updateLineItem(idx, "unit_price", parseFloat(e.target.value) || 0)}
                                  className="h-8 text-xs"
                                />
                              </td>
                              <td className="p-2 text-end font-mono font-semibold">
                                {(Number(li.quantity || 0) * Number(li.unit_price || 0)).toFixed(2)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Financial Totals */}
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-slate-600">{t("subtotal")}</label>
                      <Input
                        type="number"
                        step="0.01"
                        value={Number(formJson.subtotal_amount || 0)}
                        onChange={(e) => updateField("subtotal_amount", parseFloat(e.target.value) || 0)}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-600">{t("taxVat")}</label>
                      <Input
                        type="number"
                        step="0.01"
                        value={Number(formJson.tax_amount || 0)}
                        onChange={(e) => updateField("tax_amount", parseFloat(e.target.value) || 0)}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-600">{t("total")}</label>
                      <Input
                        type="number"
                        step="0.01"
                        value={Number(formJson.total_amount || 0)}
                        onChange={(e) => updateField("total_amount", parseFloat(e.target.value) || 0)}
                      />
                    </div>
                  </div>

                  {/* COA Lab Metrics Section */}
                  {(activeDoc.doc_type === "COA" || Object.keys(formJson.coa_metrics || {}).length > 0) && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                        <FlaskConical className="h-4 w-4 text-blue-600" />
                        {t("coaMetricsTitle")}
                      </div>
                      <div className="grid grid-cols-3 gap-3">
                        {["brix", "ph", "moisture"].map((metric) => (
                          <div key={metric}>
                            <label className="text-xs font-semibold uppercase text-slate-600">
                              {metric}
                            </label>
                            <Input
                              type="number"
                              step="0.1"
                              placeholder="N/A"
                              value={
                                formJson.coa_metrics?.[metric] !== undefined
                                  ? String(formJson.coa_metrics[metric])
                                  : ""
                              }
                              onChange={(e) => updateCoaMetric(metric, e.target.value)}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Reviewer Controls */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-600">{t("reviewedBy")}</label>
                    <Input value={reviewedBy} onChange={(e) => setReviewedBy(e.target.value)} />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">{t("verificationNotes")}</label>
                    <Input
                      value={reviewNotes}
                      onChange={(e) => setReviewNotes(e.target.value)}
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={forceOverride}
                    onChange={(e) => setForceOverride(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  {t("forceOverrideLabel")}
                </label>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="success"
                    disabled={submitting}
                    onClick={() => handleSubmitReview("APPROVE")}
                    className="flex-1"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    {t("approveRunRules")}
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={submitting}
                    onClick={() => handleSubmitReview("REJECT")}
                  >
                    <XCircle className="h-4 w-4" /> {t("rejectBtn")}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
