"use client";

import React, { useEffect, useState } from "react";
import { Check, Plus, RefreshCw, Shield, Users, X } from "lucide-react";
import { api } from "@/lib/api";
import { useLanguage } from "@/context/LanguageContext";
import { AuthUser, Role } from "@/lib/types";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "@/components/ui/primitives";

const PERMISSION_COLUMNS = [
  { key: "dashboard", label: "Dashboard" },
  { key: "procurement", label: "POs" },
  { key: "dock_upload", label: "Scan" },
  { key: "ocr_review", label: "HITL" },
  { key: "inventory", label: "Stock/QA" },
  { key: "finance", label: "Finance" },
  { key: "audit_view", label: "Audit" },
  { key: "rules_manage", label: "Rules" },
  { key: "users_manage", label: "Users" },
];

export default function UsersPage() {
  const { t } = useLanguage();
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [showNew, setShowNew] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [department, setDepartment] = useState("Procurement & Dock");
  const [password, setPassword] = useState("Welcome123!");
  const [roleId, setRoleId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const [u, r] = await Promise.all([api.listUsers(), api.listRoles()]);
    setUsers(u);
    setRoles(r);
    if (r[2] && !roleId) setRoleId(String(r[2].id));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.createUser({
        full_name: fullName,
        email,
        department,
        password,
        role_id: Number(roleId),
      });
      setShowNew(false);
      setFullName("");
      setEmail("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create user");
    }
  };

  const handleChangeRole = async (userId: number, newRoleId: number) => {
    await api.updateUser(userId, { role_id: newRoleId });
    await load();
  };

  const handleToggleActive = async (u: AuthUser) => {
    await api.updateUser(u.id, { is_active: !u.is_active });
    await load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <Users className="h-6 w-6 text-blue-600" />
            {t("usersTitle")}
          </h1>
          <p className="text-sm text-slate-500">
            {t("usersSubtitle")}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" /> {t("refresh")}
          </Button>
          <Button size="sm" onClick={() => setShowNew((v) => !v)}>
            <Plus className="h-4 w-4" /> {t("addUserBtn")}
          </Button>
        </div>
      </div>

      {showNew && (
        <Card className="border-blue-200">
          <CardHeader>
            <CardTitle>{t("createUserTitle")}</CardTitle>
            <CardDescription>{t("createUserDesc")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateUser} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-600">{t("fullName")}</label>
                <Input value={fullName} onChange={(e) => setFullName(e.target.value)} required />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">{t("corporateEmail")}</label>
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">{t("departmentName")}</label>
                <Input value={department} onChange={(e) => setDepartment(e.target.value)} required />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">{t("roleLevel")}</label>
                <select
                  value={roleId}
                  onChange={(e) => setRoleId(e.target.value)}
                  className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">{t("tempPassword")}</label>
                <Input value={password} onChange={(e) => setPassword(e.target.value)} required />
              </div>
              <div className="flex items-end gap-2">
                <Button type="submit">{t("createAccountBtn")}</Button>
                <Button type="button" variant="outline" onClick={() => setShowNew(false)}>
                  {t("cancel")}
                </Button>
              </div>
            </form>
            {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}
          </CardContent>
        </Card>
      )}

      {/* Users Table */}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="text-start px-4 py-3">{t("colUser")}</th>
                <th className="text-start px-4 py-3">{t("colDepartment")}</th>
                <th className="text-start px-4 py-3">{t("colAssignedRole")}</th>
                <th className="text-start px-4 py-3">{t("status")}</th>
                <th className="text-end px-4 py-3">{t("actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{u.full_name}</div>
                    <div className="text-xs font-mono text-slate-500">{u.email}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">{u.department}</td>
                  <td className="px-4 py-3">
                    <select
                      value={u.role_id || ""}
                      onChange={(e) => handleChangeRole(u.id, Number(e.target.value))}
                      className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold"
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={u.is_active ? "success" : "danger"}>
                      {u.is_active ? "ACTIVE" : "DISABLED"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-end">
                    <Button size="sm" variant="outline" onClick={() => handleToggleActive(u)}>
                      {u.is_active ? t("deactivateBtn") : t("reactivateBtn")}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Role Privilege Matrix */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-blue-600" />
            {t("privilegeMatrixTitle")}
          </CardTitle>
          <CardDescription>{t("privilegeMatrixDesc")}</CardDescription>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-y border-slate-200 uppercase text-slate-500">
              <tr>
                <th className="text-start px-4 py-2.5">{t("colAssignedRole")}</th>
                {PERMISSION_COLUMNS.map((c) => (
                  <th key={c.key} className="text-center px-2 py-2.5">
                    {c.label}
                  </th>
                ))}
                <th className="text-start px-4 py-2.5">{t("allowedOcrDocs")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {roles.map((r) => {
                const perms = r.permissions || {};
                const docTypes = Array.isArray(perms.ocr_doc_types) ? perms.ocr_doc_types : [];
                return (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-900">{r.name}</td>
                    {PERMISSION_COLUMNS.map((c) => {
                      const granted =
                        perms["*"] === true ||
                        perms[c.key] === true ||
                        (perms["view_all"] === true && c.key !== "rules_manage" && c.key !== "users_manage");
                      return (
                        <td key={c.key} className="text-center px-2 py-2.5">
                          {granted ? (
                            <Check className="h-4 w-4 text-emerald-600 mx-auto" />
                          ) : (
                            <X className="h-4 w-4 text-slate-300 mx-auto" />
                          )}
                        </td>
                      );
                    })}
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                      {docTypes.join(", ") || "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
