import {
  AnalyticsSummary,
  AnomalySummary,
  AuditLog,
  AuthUser,
  BatchGenealogy,
  BatchRecallResponse,
  CompanyProfile,
  CustomFieldDefinition,
  CustomFieldEntity,
  CustomFieldType,
  Customer,
  CustomerInvoice,
  DashboardSummary,
  DraftAccrual,
  ExtractedDocData,
  FEFOConsumeResponse,
  ForecastSummary,
  Item,
  JournalEntry,
  LoginResponse,
  LowStockAlert,
  MLRegistryStatus,
  NavBadgeCounts,
  OCRConfig,
  OCRCorrection,
  OCRDocType,
  OCRDocument,
  OCRSelfTestResult,
  PaymentStatus,
  PostAccrualsResponse,
  PurchaseOrder,
  QCWorkflowStage,
  QualitySpec,
  Role,
  StockBatch,
  StorageOptimizationSummary,
  Supplier,
  SupplierInvoice,
  SystemRule,
  Warehouse,
  WarehouseBin,
  WarehouseType,
  WhatIfRequest,
  WhatIfResponse,
} from "./types";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const TOKEN_KEY = "holistic_erp_token";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init?.headers || {});
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.detail) message = String(body.detail);
    } catch {
      const txt = await res.text().catch(() => "");
      if (txt) message = txt;
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  // Auth & RBAC
  login: (email: string, password: string) =>
    apiFetch<LoginResponse>("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    }),
  getMe: () => apiFetch<AuthUser>("/api/auth/me"),
  listRoles: () => apiFetch<Role[]>("/api/auth/roles"),
  listUsers: () => apiFetch<AuthUser[]>("/api/auth/users"),
  createUser: (payload: {
    email: string;
    full_name: string;
    department: string;
    password: string;
    role_id: number;
  }) =>
    apiFetch<AuthUser>("/api/auth/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  updateUser: (
    userId: number,
    payload: {
      full_name?: string;
      department?: string;
      role_id?: number;
      is_active?: boolean;
      password?: string;
    }
  ) =>
    apiFetch<AuthUser>(`/api/auth/users/${userId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  // Audit Trail
  listAuditLogs: (params?: { action?: string; entity_type?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.action) qs.set("action", params.action);
    if (params?.entity_type) qs.set("entity_type", params.entity_type);
    if (params?.search) qs.set("search", params.search);
    const q = qs.toString();
    return apiFetch<AuditLog[]>(`/api/audit/logs${q ? `?${q}` : ""}`);
  },

  // Dashboard & Live Badges
  getDashboard: () => apiFetch<DashboardSummary>("/api/dashboard/summary"),
  getAnalytics: () => apiFetch<AnalyticsSummary>("/api/dashboard/analytics"),
  getNavBadges: () => apiFetch<NavBadgeCounts>("/api/dashboard/badges"),

  // Procurement & OCR
  listPOs: () => apiFetch<PurchaseOrder[]>("/api/procurement/purchase-orders"),
  createPO: (payload: {
    po_number: string;
    supplier_id: number;
    currency: string;
    expected_delivery_date?: string;
    notes?: string;
    custom_attributes?: Record<string, unknown>;
    items: Array<{ item_id: number; ordered_quantity: number; unit_price: number }>;
  }) =>
    apiFetch<PurchaseOrder>("/api/procurement/purchase-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  uploadDocument: async (formData: FormData): Promise<OCRDocument> => {
    const token = getStoredToken();
    const headers: Record<string, string> = {};
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const res = await fetch(`${API_BASE}/api/procurement/upload`, {
      method: "POST",
      headers,
      body: formData,
    });
    if (!res.ok) {
      let msg = `Upload failed (${res.status})`;
      try {
        const j = await res.json();
        if (j?.detail) msg = String(j.detail);
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    return res.json();
  },

  listDocuments: (status?: string) =>
    apiFetch<OCRDocument[]>(
      status ? `/api/procurement/documents?status=${status}` : "/api/procurement/documents"
    ),
  getDocument: (id: number) => apiFetch<OCRDocument>(`/api/procurement/documents/${id}`),
  getDocumentFileUrl: (id: number) => {
    const token = getStoredToken();
    return `${API_BASE}/api/procurement/documents/${id}/file${token ? `?token=${encodeURIComponent(token)}` : ""}`;
  },

  reviewDocument: (
    id: number,
    payload: {
      action: "APPROVE" | "REJECT";
      extracted_json: ExtractedDocData;
      po_id?: number | null;
      reviewed_by: string;
      review_notes?: string;
      force_override_discrepancy?: boolean;
    }
  ) =>
    apiFetch<OCRDocument>(`/api/procurement/documents/${id}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  // Inventory
  listWarehouses: () => apiFetch<Warehouse[]>("/api/inventory/warehouses"),
  listBatches: (warehouseType?: WarehouseType | "ALL") =>
    apiFetch<StockBatch[]>(
      warehouseType && warehouseType !== "ALL"
        ? `/api/inventory/batches?warehouse_type=${warehouseType}`
        : "/api/inventory/batches"
    ),
  batchDisposition: (
    batchId: number,
    payload: { action: "RELEASE" | "RECYCLE" | "DESTROY"; performed_by: string; notes?: string }
  ) =>
    apiFetch<StockBatch>(`/api/inventory/batches/${batchId}/disposition`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  transferBatch: (
    batchId: number,
    payload: { to_warehouse_id: number; quantity?: number; notes?: string }
  ) =>
    apiFetch<StockBatch>(`/api/inventory/batches/${batchId}/transfer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  consumeStockFefo: (payload: {
    item_id: number;
    quantity: number;
    production_ref?: string;
    notes?: string;
  }) =>
    apiFetch<FEFOConsumeResponse>("/api/inventory/consume", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  getLowStockAlerts: () => apiFetch<LowStockAlert[]>("/api/inventory/low-stock"),
  updateBatchAttributes: (batchId: number, custom_attributes: Record<string, unknown>) =>
    apiFetch<StockBatch>(`/api/inventory/batches/${batchId}/attributes`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ custom_attributes }),
    }),
  listWarehouseBins: (warehouseId?: number) =>
    apiFetch<WarehouseBin[]>(
      warehouseId ? `/api/inventory/bins?warehouse_id=${warehouseId}` : "/api/inventory/bins"
    ),
  createWarehouseBin: (payload: {
    warehouse_id: number;
    code: string;
    zone_name: string;
    aisle: string;
    rack: string;
    level: string;
    storage_condition: string;
    max_capacity_units: number;
    dock_distance_score: number;
  }) =>
    apiFetch<WarehouseBin>("/api/inventory/bins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  getStorageOptimization: () =>
    apiFetch<StorageOptimizationSummary>("/api/inventory/storage-optimization"),
  assignBatchBin: (payload: { batch_id: number; target_bin_id: number; notes?: string }) =>
    apiFetch<StockBatch>("/api/inventory/bins/assign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  produceStageBatch: (payload: {
    output_item_id: number;
    output_lot_number: string;
    output_quantity: number;
    qc_stage_code: string;
    work_order_ref?: string;
    inputs: Array<{ batch_id: number; quantity: number }>;
    notes?: string;
  }) =>
    apiFetch<StockBatch>("/api/inventory/produce-stage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  inspectBatchQc: (
    batchId: number,
    payload: { measurements: Record<string, number>; notes?: string; force_release?: boolean }
  ) =>
    apiFetch<StockBatch>(`/api/inventory/batches/${batchId}/inspect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  getBatchGenealogy: (batchId: number) =>
    apiFetch<BatchGenealogy>(`/api/inventory/batches/${batchId}/genealogy`),
  executeBatchRecall: (batchId: number, payload: { reason: string; include_current?: boolean }) =>
    apiFetch<BatchRecallResponse>(`/api/inventory/batches/${batchId}/recall`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  // Finance (AP, AR & Algerian SCF Subledger)
  listInvoices: () => apiFetch<SupplierInvoice[]>("/api/finance/invoices"),
  updateInvoicePayment: (id: number, payment_status: PaymentStatus, notes?: string) =>
    apiFetch<SupplierInvoice>(`/api/finance/invoices/${id}/payment`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payment_status, notes }),
    }),
  listCustomers: () => apiFetch<Customer[]>("/api/finance/customers"),
  createCustomer: (payload: {
    code: string;
    name: string;
    email?: string;
    city?: string;
    credit_limit: number;
    payment_terms_days?: number;
    avg_payment_delay_days?: number;
  }) =>
    apiFetch<Customer>("/api/finance/customers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  listReceivables: () => apiFetch<CustomerInvoice[]>("/api/finance/receivables"),
  createReceivable: (payload: {
    invoice_number: string;
    customer_id: number;
    due_date: string;
    subtotal_amount: number;
    notes?: string;
  }) =>
    apiFetch<CustomerInvoice>("/api/finance/receivables", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  updateReceivablePayment: (id: number, payment_status: PaymentStatus, notes?: string) =>
    apiFetch<CustomerInvoice>(`/api/finance/receivables/${id}/payment`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payment_status, notes }),
    }),
  listJournalEntries: (sourceType?: string) =>
    apiFetch<JournalEntry[]>(
      sourceType ? `/api/finance/journal?source_type=${sourceType}` : "/api/finance/journal"
    ),
  getDraftAccruals: () => apiFetch<DraftAccrual[]>("/api/finance/accruals/preview"),
  postDraftAccruals: (po_ids?: number[]) =>
    apiFetch<PostAccrualsResponse>("/api/finance/accruals/post", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ po_ids: po_ids ?? null }),
    }),

  // AI Intelligence, Forecasting, What-If, Fraud Radar & Trained ML Models
  getAiForecast: () => apiFetch<ForecastSummary>("/api/ai/forecast"),
  runWhatIfSimulation: (payload: WhatIfRequest) =>
    apiFetch<WhatIfResponse>("/api/ai/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  getAiAnomalies: () => apiFetch<AnomalySummary>("/api/ai/anomalies"),
  listLearnedCorrections: () => apiFetch<OCRCorrection[]>("/api/ai/corrections"),
  getMlStatus: () => apiFetch<MLRegistryStatus>("/api/ai/ml/status"),
  retrainMlModels: () =>
    apiFetch<MLRegistryStatus>("/api/ai/ml/retrain", {
      method: "POST",
    }),

  // Master Data & Configurable Rules
  listSuppliers: () => apiFetch<Supplier[]>("/api/master/suppliers"),
  createSupplier: (payload: {
    code: string;
    name: string;
    tax_id?: string;
    email?: string;
    phone?: string;
    country?: string;
    payment_terms_days?: number;
    custom_attributes?: Record<string, unknown>;
  }) =>
    apiFetch<Supplier>("/api/master/suppliers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  updateSupplier: (id: number, payload: Partial<Supplier>) =>
    apiFetch<Supplier>(`/api/master/suppliers/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  listItems: () => apiFetch<Item[]>("/api/master/items"),
  createItem: (payload: {
    sku: string;
    name: string;
    category: string;
    unit_of_measure: string;
    standard_unit_price: number;
    min_brix?: number | null;
    max_brix?: number | null;
    min_ph?: number | null;
    max_ph?: number | null;
    max_moisture?: number | null;
    shelf_life_days: number;
    min_stock_level: number;
    requires_coa: boolean;
    custom_attributes?: Record<string, unknown>;
  }) =>
    apiFetch<Item>("/api/master/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  updateItem: (id: number, payload: Partial<Item>) =>
    apiFetch<Item>(`/api/master/items/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  addQualitySpec: (
    itemId: number,
    payload: { parameter_name: string; unit?: string; min_value?: number | null; max_value?: number | null }
  ) =>
    apiFetch<QualitySpec>(`/api/master/items/${itemId}/quality-specs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  deleteQualitySpec: async (specId: number) => {
    const token = getStoredToken();
    const res = await fetch(`${API_BASE}/api/master/quality-specs/${specId}`, {
      method: "DELETE",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error(`Delete failed (${res.status})`);
  },
  listMasterWarehouses: () => apiFetch<Warehouse[]>("/api/master/warehouses"),
  createWarehouse: (payload: {
    code: string;
    name: string;
    warehouse_type: WarehouseType;
    location?: string;
    capacity_units?: number;
  }) =>
    apiFetch<Warehouse>("/api/master/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  updateWarehouse: (id: number, payload: Partial<Warehouse>) =>
    apiFetch<Warehouse>(`/api/master/warehouses/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  listRules: () => apiFetch<SystemRule[]>("/api/master/rules"),
  updateRule: (id: number, value: string, is_active?: boolean) =>
    apiFetch<SystemRule>(`/api/master/rules/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value, is_active }),
    }),
  getOcrConfig: () => apiFetch<OCRConfig>("/api/master/ocr-config"),
  updateOcrConfig: (payload: {
    provider: string;
    model?: string;
    base_url?: string;
    api_key?: string;
  }) =>
    apiFetch<OCRConfig>("/api/master/ocr-config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  testOcrConfig: () =>
    apiFetch<OCRSelfTestResult>("/api/master/ocr-config/test", {
      method: "POST",
    }),

  // Multi-Industry Schema Studio (Admin-Managed Custom Attributes)
  listCustomFields: (entityType?: CustomFieldEntity, includeInactive = false) => {
    const qs = new URLSearchParams();
    if (entityType) qs.set("entity_type", entityType);
    if (includeInactive) qs.set("include_inactive", "true");
    const q = qs.toString();
    return apiFetch<CustomFieldDefinition[]>(`/api/schema/fields${q ? `?${q}` : ""}`);
  },
  createCustomField: (payload: {
    entity_type: CustomFieldEntity;
    field_key: string;
    label: string;
    field_type: CustomFieldType;
    options?: string[];
    unit?: string;
    is_required?: boolean;
    show_in_table?: boolean;
    allowed_edit_roles: string[];
    display_order?: number;
  }) =>
    apiFetch<CustomFieldDefinition>("/api/schema/fields", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  updateCustomField: (
    fieldId: number,
    payload: Partial<{
      label: string;
      field_type: CustomFieldType;
      options: string[];
      unit: string;
      is_required: boolean;
      show_in_table: boolean;
      allowed_edit_roles: string[];
      display_order: number;
      is_active: boolean;
    }>
  ) =>
    apiFetch<CustomFieldDefinition>(`/api/schema/fields/${fieldId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  deleteCustomField: async (fieldId: number) => {
    const token = getStoredToken();
    const res = await fetch(`${API_BASE}/api/schema/fields/${fieldId}`, {
      method: "DELETE",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error(`Delete failed (${res.status})`);
  },
  getCompanyProfile: () => apiFetch<CompanyProfile>("/api/schema/profile"),
  applyIndustryPreset: (preset_key: string, replace_existing = false) =>
    apiFetch<CustomFieldDefinition[]>("/api/schema/apply-preset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ preset_key, replace_existing }),
    }),
  listQcStages: (includeInactive = false) =>
    apiFetch<QCWorkflowStage[]>(
      includeInactive ? "/api/schema/qc-stages?include_inactive=true" : "/api/schema/qc-stages"
    ),
  createQcStage: (payload: {
    stage_code: string;
    stage_name: string;
    stage_order: number;
    applies_to_category: string;
    auto_quarantine: boolean;
    requires_lab_test: boolean;
    allowed_signoff_roles: string[];
    required_parameters: string[];
    description?: string;
  }) =>
    apiFetch<QCWorkflowStage>("/api/schema/qc-stages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  updateQcStage: (stageId: number, payload: Partial<QCWorkflowStage>) =>
    apiFetch<QCWorkflowStage>(`/api/schema/qc-stages/${stageId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  deleteQcStage: async (stageId: number) => {
    const token = getStoredToken();
    const res = await fetch(`${API_BASE}/api/schema/qc-stages/${stageId}`, {
      method: "DELETE",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error(`Delete failed (${res.status})`);
  },
};

export const DOC_TYPE_LABELS: Record<OCRDocType, string> = {
  PURCHASE_ORDER: "Purchase Order (Bon d'Achat)",
  DELIVERY_NOTE: "Delivery Note",
  INVOICE: "Supplier Invoice",
  COA: "Certificate of Analysis (COA)",
  CUSTOMS: "Customs Declaration",
};
