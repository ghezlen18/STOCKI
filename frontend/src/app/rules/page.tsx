"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  KeyRound,
  Loader2,
  Play,
  Save,
  Sliders,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api } from "@/lib/api";
import { OCRConfig, OCRSelfTestResult, SystemRule } from "@/lib/types";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

const OCR_PROVIDERS = [
  {
    id: "hybrid",
    label: "Hybrid Auto",
    desc: "Uses Vision AI if key is configured; otherwise local PDF text parser & Pillow preprocessing.",
    defaultModel: "gemini-2.0-flash",
  },
  {
    id: "gemini_vision",
    label: "Google Gemini Vision",
    desc: "Native multimodal Vision OCR for camera photos & multi-page PDFs (recommended for live scans).",
    defaultModel: "gemini-2.0-flash",
  },
  {
    id: "vision_llm",
    label: "OpenAI / Vision-LLM",
    desc: "Any OpenAI-compatible Vision API (OpenAI GPT-4o, OpenRouter, Groq, or local Ollama).",
    defaultModel: "gpt-4o-mini",
  },
  {
    id: "paddleocr",
    label: "PaddleOCR (Local)",
    desc: "Offline on-premise OCR model running inside the backend worker.",
    defaultModel: "paddleocr-en",
  },
  {
    id: "docling",
    label: "Docling (Local)",
    desc: "IBM Docling structured PDF/table document parser running locally.",
    defaultModel: "docling-v2",
  },
];

export default function RulesPage() {
  const [rules, setRules] = useState<SystemRule[]>([]);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [savedId, setSavedId] = useState<number | null>(null);

  // OCR Engine state
  const [ocrCfg, setOcrCfg] = useState<OCRConfig | null>(null);
  const [provider, setProvider] = useState("hybrid");
  const [model, setModel] = useState("gemini-2.0-flash");
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [apiKey, setApiKey] = useState("");
  const [savingOcr, setSavingOcr] = useState(false);
  const [ocrSavedMsg, setOcrSavedMsg] = useState<string | null>(null);
  const [testingOcr, setTestingOcr] = useState(false);
  const [testResult, setTestResult] = useState<OCRSelfTestResult | null>(null);

  const load = async () => {
    const [ruleList, cfg] = await Promise.all([api.listRules(), api.getOcrConfig()]);
    setRules(ruleList);
    const initial: Record<number, string> = {};
    ruleList.forEach((r) => (initial[r.id] = r.value));
    setDrafts(initial);

    setOcrCfg(cfg);
    setProvider(cfg.provider);
    setModel(cfg.model);
    setBaseUrl(cfg.base_url);
  };

  useEffect(() => {
    load();
  }, []);

  const handleSaveRule = async (rule: SystemRule) => {
    const updated = await api.updateRule(rule.id, drafts[rule.id] ?? rule.value, rule.is_active);
    setRules((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    setSavedId(rule.id);
    setTimeout(() => setSavedId(null), 2000);
  };

  const handleSaveOcr = async (clearKey = false) => {
    setSavingOcr(true);
    setOcrSavedMsg(null);
    try {
      const updated = await api.updateOcrConfig({
        provider,
        model,
        base_url: baseUrl,
        api_key: clearKey ? "__CLEAR__" : apiKey.trim() || undefined,
      });
      setOcrCfg(updated);
      setApiKey("");
      setOcrSavedMsg(
        clearKey ? "API key cleared; reverted to local fallback." : "OCR engine configuration saved & audited."
      );
    } finally {
      setSavingOcr(false);
    }
  };

  const handleSelfTest = async () => {
    setTestingOcr(true);
    setTestResult(null);
    try {
      const res = await api.testOcrConfig();
      setTestResult(res);
    } finally {
      setTestingOcr(false);
    }
  };

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
          <Sliders className="h-6 w-6 text-blue-600" />
          Rules Engine &amp; AI OCR Configuration
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Configure the active visual OCR extraction engine and database-driven management rules (règles de gestion) without code changes.
        </p>
      </div>

      {/* Section 1: AI OCR Engine Configuration */}
      <Card className="border-blue-200">
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Cpu className="h-5 w-5 text-blue-600" />
                AI OCR Extraction Engine (Gap #1)
              </CardTitle>
              <CardDescription className="mt-1">
                Switch between real multimodal Vision AI (Gemini / OpenAI) and local engines (PaddleOCR / Docling / Hybrid).
              </CardDescription>
            </div>
            {ocrCfg && (
              <Badge variant={ocrCfg.has_api_key ? "success" : "warning"}>
                {ocrCfg.has_api_key
                  ? `API Key Active (${ocrCfg.api_key_masked})`
                  : "Local Fallback Mode (No Vision Key)"}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Provider Selector Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {OCR_PROVIDERS.map((p) => {
              const active = provider === p.id;
              const readiness = ocrCfg?.readiness?.[p.id];
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setProvider(p.id);
                    if (p.id === "gemini_vision" && !model.startsWith("gemini")) {
                      setModel(p.defaultModel);
                    } else if (p.id === "vision_llm" && model.startsWith("gemini")) {
                      setModel(p.defaultModel);
                    }
                  }}
                  className={cn(
                    "rounded-xl border p-3 text-left transition-all",
                    active
                      ? "border-blue-600 bg-blue-50/70 ring-2 ring-blue-500/20"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-slate-900">{p.label}</span>
                    {readiness && (
                      <Badge variant={readiness.ready ? "success" : "neutral"}>
                        {readiness.ready ? "Ready" : "Setup"}
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">{p.desc}</p>
                </button>
              );
            })}
          </div>

          {/* Model, Endpoint & API Key Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div>
              <label className="text-xs font-semibold text-slate-600">Vision Model Name</label>
              <Input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="gemini-2.0-flash or gpt-4o-mini"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">
                OpenAI-Compatible Base URL
              </label>
              <Input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                disabled={provider === "gemini_vision" || provider === "paddleocr" || provider === "docling"}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                <KeyRound className="h-3 w-3" /> Vision API Key (Gemini / OpenAI)
              </label>
              <Input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={ocrCfg?.has_api_key ? `Saved (${ocrCfg.api_key_masked}) — paste to replace` : "Paste API key for real image OCR"}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button size="sm" disabled={savingOcr} onClick={() => handleSaveOcr(false)}>
              {savingOcr ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save OCR Engine
            </Button>
            <Button size="sm" variant="outline" disabled={testingOcr} onClick={handleSelfTest}>
              {testingOcr ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              Run Live Self-Test on Sample Scan
            </Button>
            {ocrCfg?.has_api_key && (
              <Button size="sm" variant="ghost" disabled={savingOcr} onClick={() => handleSaveOcr(true)}>
                <Trash2 className="h-3.5 w-3.5 text-rose-600" /> Clear API Key
              </Button>
            )}
            {ocrSavedMsg && (
              <span className="text-xs font-medium text-emerald-700 flex items-center gap-1 ml-1">
                <CheckCircle2 className="h-3.5 w-3.5" /> {ocrSavedMsg}
              </span>
            )}
          </div>

          {/* Live Self-Test Result */}
          {testResult && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <Sparkles className="h-4 w-4 text-blue-600" />
                  Self-Test Complete on <span className="font-mono">{testResult.sample_file}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant="info">Provider: {testResult.provider_used}</Badge>
                  <Badge variant={testResult.extraction_mode === "vision_ai" ? "success" : "neutral"}>
                    Mode: {testResult.extraction_mode}
                  </Badge>
                  <Badge variant="success">{Math.round(testResult.confidence_score * 100)}% conf</Badge>
                  <Badge variant="neutral">{testResult.latency_ms} ms</Badge>
                </div>
              </div>
              {testResult.warnings.length > 0 && (
                <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  {testResult.warnings.join(" | ")}
                </div>
              )}
              <pre className="rounded-lg bg-slate-950 text-emerald-300 p-3 text-[11px] font-mono overflow-x-auto max-h-52">
                {JSON.stringify(testResult.extracted_preview, null, 2)}
              </pre>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Section 2: Configurable Business Rules */}
      <div className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
          Business Management Rules (Règles de Gestion)
        </h2>
        {rules.map((rule) => (
          <Card key={rule.id}>
            <CardHeader className="pb-2 flex flex-row items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle>{rule.label}</CardTitle>
                  <Badge variant="info">{rule.category}</Badge>
                </div>
                <CardDescription className="mt-1">{rule.description}</CardDescription>
              </div>
              <span className="font-mono text-[11px] text-slate-400">{rule.rule_key}</span>
            </CardHeader>
            <CardContent className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
              <div className="w-full sm:w-56">
                {rule.value_type === "bool" ? (
                  <select
                    value={drafts[rule.id] ?? rule.value}
                    onChange={(e) => setDrafts((d) => ({ ...d, [rule.id]: e.target.value }))}
                    className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="true">Enabled (true)</option>
                    <option value="false">Disabled (false)</option>
                  </select>
                ) : (
                  <Input
                    type="number"
                    step="0.01"
                    value={drafts[rule.id] ?? rule.value}
                    onChange={(e) => setDrafts((d) => ({ ...d, [rule.id]: e.target.value }))}
                  />
                )}
              </div>
              <Button size="sm" onClick={() => handleSaveRule(rule)}>
                {savedId === rule.id ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" /> Saved
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" /> Save Rule
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
