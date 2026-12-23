"use client";

import React from "react";
import { Lock } from "lucide-react";
import { CustomFieldDefinition } from "@/lib/types";
import { Input } from "@/components/ui/primitives";

interface CustomAttributesFormProps {
  fields: CustomFieldDefinition[];
  values: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
  userRole?: string;
  heading?: string;
  lockedLabel?: string;
}

export function canRoleEditField(field: CustomFieldDefinition, userRole?: string): boolean {
  if (!userRole) return false;
  if (userRole === "ADMIN") return true;
  return (field.allowed_edit_roles || []).includes(userRole);
}

export function CustomAttributesForm({
  fields,
  values,
  onChange,
  userRole,
  heading = "Industry Custom Attributes",
  lockedLabel = "Read-only for your role",
}: CustomAttributesFormProps) {
  if (!fields.length) return null;

  const setVal = (key: string, val: unknown) => {
    onChange({ ...values, [key]: val });
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[#0F2942]">{heading}</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {fields.map((f) => {
          const editable = canRoleEditField(f, userRole);
          const raw = values[f.field_key];
          return (
            <div key={f.id} className="space-y-1">
              <label className="text-xs font-semibold text-slate-600 flex items-center justify-between gap-1">
                <span>
                  {f.label}
                  {f.unit ? ` (${f.unit})` : ""}
                  {f.is_required ? " *" : ""}
                </span>
                {!editable && (
                  <span
                    className="inline-flex items-center gap-0.5 text-[10px] font-medium text-amber-700"
                    title={`${lockedLabel} (${f.allowed_edit_roles.join(", ")})`}
                  >
                    <Lock className="h-3 w-3" /> {f.allowed_edit_roles.filter((r) => r !== "ADMIN").join("/") || "ADMIN"}
                  </span>
                )}
              </label>

              {f.field_type === "SELECT" ? (
                <select
                  disabled={!editable}
                  value={raw === undefined || raw === null ? "" : String(raw)}
                  onChange={(e) => setVal(f.field_key, e.target.value)}
                  className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100 disabled:text-slate-400"
                >
                  <option value="">—</option>
                  {(f.options || []).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : f.field_type === "BOOLEAN" ? (
                <label className="flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm">
                  <input
                    type="checkbox"
                    disabled={!editable}
                    checked={Boolean(raw)}
                    onChange={(e) => setVal(f.field_key, e.target.checked)}
                    className="accent-[#059669]"
                  />
                  <span className="text-xs text-slate-700">{Boolean(raw) ? "Yes / Conform" : "No"}</span>
                </label>
              ) : (
                <Input
                  type={f.field_type === "NUMBER" ? "number" : f.field_type === "DATE" ? "date" : "text"}
                  step={f.field_type === "NUMBER" ? "any" : undefined}
                  disabled={!editable}
                  required={f.is_required && editable}
                  value={raw === undefined || raw === null ? "" : String(raw)}
                  onChange={(e) => setVal(f.field_key, e.target.value)}
                  placeholder={f.unit ? `e.g. 20 ${f.unit}` : "..."}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function formatCustomAttrValue(field: CustomFieldDefinition, val: unknown): string {
  if (val === undefined || val === null || val === "") return "—";
  if (field.field_type === "BOOLEAN") return val ? "Yes" : "No";
  return field.unit ? `${val} ${field.unit}` : String(val);
}

export function CustomAttributeBadges({
  fields,
  values,
}: {
  fields: CustomFieldDefinition[];
  values?: Record<string, unknown>;
}) {
  const map = values || {};
  const visible = fields.filter((f) => f.show_in_table && map[f.field_key] !== undefined && map[f.field_key] !== "");
  if (!visible.length) return null;
  return (
    <div className="flex flex-wrap gap-1 mt-1">
      {visible.map((f) => (
        <span
          key={f.id}
          className="inline-flex items-center gap-1 rounded-md bg-[#EEF3F8] border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-[#0F2942]"
        >
          <span className="text-slate-500">{f.label}:</span>
          <span className="font-semibold">{formatCustomAttrValue(f, map[f.field_key])}</span>
        </span>
      ))}
    </div>
  );
}
