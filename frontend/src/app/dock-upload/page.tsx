"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Camera,
  CheckCircle2,
  FileSpreadsheet,
  FileUp,
  FlaskConical,
  Loader2,
  Receipt,
  ShieldAlert,
  Sparkles,
  Truck,
  Globe,
  AlertTriangle,
} from "lucide-react";
import { api, DOC_TYPE_LABELS } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { OCRDocType, OCRDocument, PurchaseOrder } from "@/lib/types";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

const DOC_TYPES: Array<{
  type: OCRDocType;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { type: "PURCHASE_ORDER", label: "Purchase Order (Bon d'Achat)", desc: "Scan paper PO -> auto-creates PO", icon: FileSpreadsheet },
  { type: "DELIVERY_NOTE", label: "Delivery Note", desc: "Dock receiving & qty check", icon: Truck },
  { type: "COA", label: "Lab COA", desc: "Brix, pH & Moisture Quality Gate", icon: FlaskConical },
  { type: "INVOICE", label: "Supplier Invoice", desc: "3-Way Match & Finance AP", icon: Receipt },
  { type: "CUSTOMS", label: "Customs Form", desc: "Import clearance archive", icon: Globe },
];

export default function DockUploadPage() {
  const { user, allowedDocTypes } = useAuth();
  const { t } = useLanguage();
  const permittedTypes = allowedDocTypes();
  const visibleDocTypes = DOC_TYPES.filter((d) => permittedTypes.includes(d.type));

  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [selectedPoId, setSelectedPoId] = useState<string>("");
  const [docType, setDocType] = useState<OCRDocType>(visibleDocTypes[0]?.type || "DELIVERY_NOTE");
  const [uploadedBy, setUploadedBy] = useState(user?.full_name || "Dock / Lab Operator");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resultDoc, setResultDoc] = useState<OCRDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offlineQueueCount, setOfflineQueueCount] = useState(0);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const OFFLINE_QUEUE_KEY = "holistic_erp_offline_scans";

  const syncOfflineQueue = async () => {
    if (typeof window === "undefined" || !navigator.onLine) return;
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return;
    try {
      const queued: Array<{
        filename: string;
        mime: string;
        dataUrl: string;
        doc_type: OCRDocType;
        po_id: string;
        uploaded_by: string;
      }> = JSON.parse(raw);
      if (!queued.length) return;
      const remaining = [];
      for (const item of queued) {
        try {
          const blob = await (await fetch(item.dataUrl)).blob();
          const f = new File([blob], item.filename, { type: item.mime });
          const fd = new FormData();
          fd.append("file", f);
          fd.append("doc_type", item.doc_type);
          if (item.po_id) fd.append("po_id", item.po_id);
          fd.append("uploaded_by", item.uploaded_by);
          const uploaded = await api.uploadDocument(fd);
          setResultDoc(uploaded);
        } catch {
          remaining.push(item);
        }
      }
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
      setOfflineQueueCount(remaining.length);
    } catch {
      // ignore corrupt storage
    }
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const q = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || "[]");
        setOfflineQueueCount(Array.isArray(q) ? q.length : 0);
      } catch {
        // ignore
      }
      window.addEventListener("online", syncOfflineQueue);
    }
    api.listPOs().then((list) => {
      setPos(list);
      const open = list.find((p) => p.status === "ISSUED") || list[0];
      if (open) setSelectedPoId(String(open.id));
    }).catch(() => {});
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("online", syncOfflineQueue);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectFile = (f: File | null) => {
    setFile(f);
    setResultDoc(null);
    setError(null);
    if (f && f.type.startsWith("image/")) {
      setPreviewUrl(URL.createObjectURL(f));
    } else {
      setPreviewUrl(null);
    }
  };

  const pollUntilProcessed = async (docId: number): Promise<OCRDocument> => {
    for (let i = 0; i < 15; i++) {
      const current = await api.getDocument(docId);
      if (current.status !== "PROCESSING") return current;
      await new Promise((r) => setTimeout(r, 450));
    }
    return api.getDocument(docId);
  };

  const handleUpload = async (customFile?: File, overrideType?: OCRDocType) => {
    const targetFile = customFile || file;
    const targetType = overrideType || docType;
    if (!targetFile) {
      setError("Please capture a photo or choose a PDF/image file first.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setResultDoc(null);

    // Offline PWA Queue: store scan locally when Wi-Fi drops and auto-sync when online
    if (typeof window !== "undefined" && !navigator.onLine) {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const existing = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || "[]");
          existing.push({
            filename: targetFile.name,
            mime: targetFile.type || "application/octet-stream",
            dataUrl: String(reader.result || ""),
            doc_type: targetType,
            po_id: selectedPoId,
            uploaded_by: uploadedBy,
          });
          localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(existing));
          setOfflineQueueCount(existing.length);
          setError("You are offline — scan queued locally and will auto-upload when Wi-Fi reconnects.");
        } finally {
          setSubmitting(false);
        }
      };
      reader.readAsDataURL(targetFile);
      return;
    }

    try {
      const fd = new FormData();
      fd.append("file", targetFile);
      fd.append("doc_type", targetType);
      if (selectedPoId) fd.append("po_id", selectedPoId);
      fd.append("uploaded_by", uploadedBy);

      const initial = await api.uploadDocument(fd);
      const finished = initial.status === "PROCESSING" ? await pollUntilProcessed(initial.id) : initial;
      setResultDoc(finished);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setSubmitting(false);
    }
  };

  // One-click realistic scenario simulator for live Dock / QA demos
  const runDemoScan = async (scenario: "clean_po" | "clean_dn" | "fail_coa" | "discrepancy_inv") => {
    const po = pos.find((p) => String(p.id) === selectedPoId) || pos[0];
    const poNum = po?.po_number || "PO-2026-004";
    if (scenario === "clean_po") {
      const newNum = `PO-2026-${Math.floor(200 + Math.random() * 799)}`;
      const text = `Bon d'Achat No: ${newNum}\nSupplier: Atlas Agro Ingredients SAS\nSKU: RM-COCOA-01\nQuantity: 400\nUnit Price: 1250`;
      const f = new File([text], `bon_achat_${newNum}.txt`, { type: "text/plain" });
      setDocType("PURCHASE_ORDER");
      setFile(f);
      await handleUpload(f, "PURCHASE_ORDER");
    } else if (scenario === "clean_dn") {
      const text = `Delivery Note DN-DEMO-${Date.now().toString().slice(-4)}\nPurchase Order: ${poNum}\nLot: LOT-OK-${Date.now().toString().slice(-4)}\nStatus: Intact`;
      const f = new File([text], "dock_delivery_clean.txt", { type: "text/plain" });
      setDocType("DELIVERY_NOTE");
      setFile(f);
      await handleUpload(f, "DELIVERY_NOTE");
    } else if (scenario === "fail_coa") {
      const text = `COA-DEMO-${Date.now().toString().slice(-4)}\nPurchase Order: ${poNum}\nLot: LOT-FAIL-${Date.now().toString().slice(-4)}\nBrix: 91.5\npH: 2.1\nMoisture: 29.4`;
      const f = new File([text], "coa_high_moisture_block.txt", { type: "text/plain" });
      setDocType("COA");
      setFile(f);
      await handleUpload(f, "COA");
    } else {
      const text = `Invoice INV-DEMO-${Date.now().toString().slice(-4)}\nPurchase Order: ${poNum}\nQuantity variance test`;
      const f = new File([text], "invoice_discrepancy_mismatch.txt", { type: "text/plain" });
      setDocType("INVOICE");
      setFile(f);
      await handleUpload(f, "INVOICE");
    }
  };

  const selectedPo = pos.find((p) => String(p.id) === selectedPoId);

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {t("dockTitle")}
          </h1>
          <p className="text-sm text-slate-500">
            {t("dockSubtitle")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {offlineQueueCount > 0 && (
            <Button size="sm" variant="outline" onClick={syncOfflineQueue}>
              Sync {offlineQueueCount}
            </Button>
          )}
          <Badge variant="info">{t("pwaReady")}</Badge>
        </div>
      </div>

      {/* Step 1: Select Document Type */}
      <Card>
        <CardHeader>
          <CardTitle>{t("step1DocType")}</CardTitle>
          <CardDescription>{t("step1Desc")}</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {visibleDocTypes.map(({ type, icon: Icon }) => {
            const active = docType === type;
            return (
              <button
                key={type}
                type="button"
                onClick={() => setDocType(type)}
                className={cn(
                  "flex flex-col items-start rounded-xl border p-3.5 text-start transition-all",
                  active
                    ? "border-brand bg-brand-soft ring-2 ring-brand-accent/40"
                    : "border-slate-200 bg-white hover:border-slate-300"
                )}
              >
                <Icon className={cn("h-5 w-5 mb-2", active ? "text-brand" : "text-slate-400")} />
                <div className="text-sm font-semibold text-slate-900">{t(`doc_${type}`)}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{t(`doc_${type}_desc`)}</div>
              </button>
            );
          })}
        </CardContent>
      </Card>

      {/* Step 2: Link Purchase Order */}
      <Card>
        <CardHeader>
          <CardTitle>{t("step2LinkPo")}</CardTitle>
          <CardDescription>{t("step2Desc")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t("purchaseOrder")}</label>
              <select
                value={selectedPoId}
                onChange={(e) => setSelectedPoId(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
              >
                <option value="">{t("autoDetectPo")}</option>
                {pos.map((po) => (
                  <option key={po.id} value={po.id}>
                    {po.po_number} — {po.supplier?.name || "Supplier"} ({po.status})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">{t("operatorStation")}</label>
              <input
                value={uploadedBy}
                onChange={(e) => setUploadedBy(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          {selectedPo && selectedPo.items.length > 0 && (
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 flex flex-wrap gap-x-5 gap-y-1">
              <span>
                <strong>Expected Item:</strong> {selectedPo.items[0].item?.sku} ({selectedPo.items[0].item?.name})
              </span>
              <span>
                <strong>Ordered Qty:</strong> {selectedPo.items[0].ordered_quantity} {selectedPo.items[0].item?.unit_of_measure}
              </span>
              {selectedPo.items[0].item?.max_moisture != null && (
                <span>
                  <strong>Max Moisture:</strong> {selectedPo.items[0].item.max_moisture}%
                </span>
              )}
              {selectedPo.items[0].item?.min_ph != null && (
                <span>
                  <strong>pH Spec:</strong> {selectedPo.items[0].item.min_ph}–{selectedPo.items[0].item.max_ph}
                </span>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Step 3: Camera Capture or File Upload */}
      <Card>
        <CardHeader>
          <CardTitle>{t("step3Capture")}</CardTitle>
          <CardDescription>{t("step3Desc")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => handleSelectFile(e.target.files?.[0] || null)}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,image/*,.txt,.json"
            className="hidden"
            onChange={(e) => handleSelectFile(e.target.files?.[0] || null)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Button
              type="button"
              size="lg"
              className="w-full py-6"
              onClick={() => cameraInputRef.current?.click()}
            >
              <Camera className="h-5 w-5" />
              {t("snapCamera")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="w-full py-6"
              onClick={() => fileInputRef.current?.click()}
            >
              <FileUp className="h-5 w-5" />
              {t("uploadFileBtn")}
            </Button>
          </div>

          {file && (
            <div className="rounded-xl border border-brand-border bg-brand-soft/60 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                {previewUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={previewUrl}
                    alt="Document preview"
                    className="h-14 w-14 rounded-lg object-cover border border-slate-200"
                  />
                )}
                <div>
                  <div className="text-sm font-semibold text-slate-900">{file.name}</div>
                  <div className="text-xs text-slate-500">
                    {(file.size / 1024).toFixed(1)} KB • {t(`doc_${docType}`)}
                  </div>
                </div>
              </div>
              <Button
                type="button"
                variant="success"
                disabled={submitting}
                onClick={() => handleUpload()}
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> {t("runningOcr")}
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" /> {t("processDocBtn")}
                  </>
                )}
              </Button>
            </div>
          )}

          {/* One-Click Interactive Test Scenarios */}
          <div className="pt-3 border-t border-slate-100">
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
              {t("quickTestTitle")}
            </div>
            <div className="flex flex-wrap gap-2">
              {permittedTypes.includes("PURCHASE_ORDER") && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={submitting}
                  onClick={() => runDemoScan("clean_po")}
                >
                  {t("simCleanPo")}
                </Button>
              )}
              {permittedTypes.includes("DELIVERY_NOTE") && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={submitting}
                  onClick={() => runDemoScan("clean_dn")}
                >
                  {t("simCleanDn")}
                </Button>
              )}
              {permittedTypes.includes("COA") && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={submitting}
                  onClick={() => runDemoScan("fail_coa")}
                >
                  {t("simFailCoa")}
                </Button>
              )}
              {permittedTypes.includes("INVOICE") && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={submitting}
                  onClick={() => runDemoScan("discrepancy_inv")}
                >
                  {t("simDiscrepancyInv")}
                </Button>
              )}
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
              {error}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Instant OCR + Rules Engine Result Banner */}
      {resultDoc && (
        <Card
          className={cn(
            "border-2",
            resultDoc.rule_evaluation_json?.routing_decision === "BLOCKED_IN_QUARANTINE_ZONE"
              ? "border-rose-300 bg-rose-50/40"
              : resultDoc.status === "APPROVED"
              ? "border-emerald-300 bg-emerald-50/40"
              : "border-amber-300 bg-amber-50/40"
          )}
        >
          <CardContent className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {resultDoc.rule_evaluation_json?.routing_decision === "BLOCKED_IN_QUARANTINE_ZONE" ? (
                  <ShieldAlert className="h-5 w-5 text-rose-600" />
                ) : resultDoc.status === "APPROVED" ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                ) : (
                  <AlertTriangle className="h-5 w-5 text-amber-600" />
                )}
                <h3 className="font-bold text-slate-900">
                  Decision: {resultDoc.rule_evaluation_json?.routing_decision || resultDoc.status}
                </h3>
              </div>
              <Badge
                variant={
                  resultDoc.rule_evaluation_json?.routing_decision === "BLOCKED_IN_QUARANTINE_ZONE"
                    ? "danger"
                    : resultDoc.status === "APPROVED"
                    ? "success"
                    : "warning"
                }
              >
                {resultDoc.status} • {Math.round(resultDoc.confidence_score * 100)}% OCR conf
              </Badge>
            </div>

            <ul className="space-y-1 text-sm text-slate-700 list-disc pl-5">
              {(resultDoc.rule_evaluation_json?.actions_taken || []).map((act, idx) => (
                <li key={idx}>{act}</li>
              ))}
            </ul>

            <div className="flex flex-wrap gap-2 pt-2">
              <Link href={`/ocr-review?docId=${resultDoc.id}`}>
                <Button size="sm">{t("openSplitHitl")}</Button>
              </Link>
              <Link href="/inventory">
                <Button variant="outline" size="sm">
                  {t("viewUpdatedInv")}
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
