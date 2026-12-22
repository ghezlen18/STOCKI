"use client";

import React, { useEffect, useState } from "react";
import { Download, History, Printer, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api";
import { exportToCsv, printReport } from "@/lib/export";
import { useLanguage } from "@/context/LanguageContext";
import { AuditLog } from "@/lib/types";
import { Badge, Button, Card, CardContent, Input } from "@/components/ui/primitives";

const ENTITY_TYPES = ["", "OCRDocument", "StockBatch", "SupplierInvoice", "PurchaseOrder", "SystemRule", "User"];

export default function AuditTrailPage() {
  const { t } = useLanguage();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [entityType, setEntityType] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const list = await api.listAuditLogs({
        entity_type: entityType || undefined,
        search: search.trim() || undefined,
      });
      setLogs(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityType]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <History className="h-6 w-6 text-blue-600" />
            {t("auditTitle")}
          </h1>
          <p className="text-sm text-slate-500">
            {t("auditSubtitle")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              exportToCsv(
                "compliance_audit_trail.csv",
                ["Timestamp", "Actor", "Role", "Department", "Action", "Entity", "Entity ID", "Summary"],
                logs.map((l) => [
                  l.created_at,
                  l.actor_name,
                  l.actor_role,
                  l.department,
                  l.action,
                  l.entity_type,
                  l.entity_id || "",
                  l.summary,
                ])
              )
            }
          >
            <Download className="h-3.5 w-3.5" /> {t("exportCsv")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              printReport(
                t("auditTitle"),
                [t("colTimestamp"), t("colActorDept"), t("colAction"), t("colEntity"), t("colSummary")],
                logs.map((l) => [
                  new Date(l.created_at).toLocaleString(),
                  `${l.actor_name} (${l.actor_role})`,
                  l.action,
                  `${l.entity_type}${l.entity_id ? ` #${l.entity_id}` : ""}`,
                  l.summary,
                ])
              )
            }
          >
            <Printer className="h-3.5 w-3.5" /> {t("printPdf")}
          </Button>
          <Button variant="outline" size="sm" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" /> {t("refresh")}
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 absolute start-3 top-2.5" />
            <Input
              placeholder={t("searchAuditPlaceholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && load()}
              className="ps-9"
            />
          </div>
          <select
            value={entityType}
            onChange={(e) => setEntityType(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="">{t("allEntities")}</option>
            {ENTITY_TYPES.filter(Boolean).map((et) => (
              <option key={et} value={et}>
                {et}
              </option>
            ))}
          </select>
          <Button size="sm" onClick={load}>
            {t("filter")}
          </Button>
        </CardContent>
      </Card>

      {/* Audit Table */}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="text-start px-4 py-3">{t("colTimestamp")}</th>
                <th className="text-start px-4 py-3">{t("colActorDept")}</th>
                <th className="text-start px-4 py-3">{t("colAction")}</th>
                <th className="text-start px-4 py-3">{t("colEntity")}</th>
                <th className="text-start px-4 py-3">{t("colSummary")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 text-xs font-mono text-slate-500 whitespace-nowrap">
                    {new Date(log.created_at).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900 text-xs">{log.actor_name}</div>
                    <div className="text-[11px] text-slate-500">
                      {log.department} • <span className="font-mono">{log.actor_role}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant={
                        log.action.includes("BLOCK") || log.action.includes("DESTROY") || log.action.includes("REJECT")
                          ? "danger"
                          : log.action.includes("APPROVE") || log.action.includes("RELEASE") || log.action.includes("PAID")
                          ? "success"
                          : log.action.includes("RULE") || log.action.includes("USER")
                          ? "warning"
                          : "info"
                      }
                    >
                      {log.action}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-xs font-mono text-slate-700 whitespace-nowrap">
                    {log.entity_type}
                    {log.entity_id ? ` #${log.entity_id}` : ""}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    <div>{log.summary}</div>
                    {log.details && Object.keys(log.details).length > 0 && (
                      <div className="mt-1 font-mono text-[10px] text-slate-400 truncate max-w-md">
                        {JSON.stringify(log.details)}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && logs.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-slate-500">
                    <ShieldCheck className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                    No audit events match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
