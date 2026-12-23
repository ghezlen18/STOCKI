export type WarehouseType = "MAIN" | "BUFFER" | "BLOCKING_ZONE";
export type OCRDocType = "PURCHASE_ORDER" | "INVOICE" | "DELIVERY_NOTE" | "COA" | "CUSTOMS";
export type OCRStatus = "PROCESSING" | "NEEDS_REVIEW" | "APPROVED" | "REJECTED";
export type ConformityStatus = "CONFORMING" | "BLOCKED" | "DESTROYED" | "RECYCLED";
export type InvoiceMatchStatus = "PENDING" | "MATCHED" | "DISCREPANCY";
export type PaymentStatus = "PENDING" | "APPROVED" | "PAID" | "ON_HOLD";

export interface SystemRule {
  id: number;
  rule_key: string;
  category: string;
  label: string;
  value: string;
  value_type: string;
  description?: string | null;
  is_active: boolean;
}

export interface OCRProviderReadiness {
  ready: boolean;
  detail: string;
}

export interface OCRConfig {
  provider: string;
  model: string;
  base_url: string;
  has_api_key: boolean;
  api_key_masked?: string | null;
  readiness: Record<string, OCRProviderReadiness>;
}

export interface OCRSelfTestResult {
  provider_used: string;
  extraction_mode: string;
  confidence_score: number;
  latency_ms: number;
  warnings: string[];
  sample_file: string;
  extracted_preview: Record<string, unknown>;
}

export interface Supplier {
  id: number;
  code: string;
  name: string;
  tax_id?: string | null;
  email?: string | null;
  phone?: string | null;
  country?: string | null;
  payment_terms_days: number;
  is_active: boolean;
}

export interface QualitySpec {
  id: number;
  item_id: number;
  parameter_name: string;
  unit?: string | null;
  min_value?: number | null;
  max_value?: number | null;
  is_critical: boolean;
}

export interface Item {
  id: number;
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
  quality_specs: QualitySpec[];
}

export interface Warehouse {
  id: number;
  code: string;
  name: string;
  warehouse_type: WarehouseType;
  location?: string | null;
  capacity_units?: number | null;
  is_active: boolean;
}

export interface POItem {
  id: number;
  item_id: number;
  ordered_quantity: number;
  received_quantity: number;
  unit_price: number;
  item?: Item | null;
}

export interface PurchaseOrder {
  id: number;
  po_number: string;
  supplier_id: number;
  order_date: string;
  expected_delivery_date?: string | null;
  currency: string;
  total_amount: number;
  status: string;
  notes?: string | null;
  supplier?: Supplier | null;
  items: POItem[];
}

export interface ExtractedLineItem {
  item_id?: number;
  sku: string;
  name: string;
  quantity: number;
  unit: string;
  unit_price: number;
}

export interface ExtractedDocData {
  document_number?: string;
  doc_type?: string;
  po_number?: string;
  supplier_name?: string;
  document_date?: string;
  currency?: string;
  subtotal_amount?: number;
  tax_amount?: number;
  total_amount?: number;
  lot_number?: string;
  expiry_date?: string;
  line_items?: ExtractedLineItem[];
  coa_metrics?: Record<string, number>;
  raw_text_excerpt?: string;
  [key: string]: unknown;
}

export interface OCRDocument {
  id: number;
  po_id?: number | null;
  po_number?: string | null;
  doc_type: OCRDocType;
  original_filename: string;
  file_path: string;
  mime_type: string;
  ocr_provider: string;
  extracted_json: ExtractedDocData;
  rule_evaluation_json: {
    confidence_ok?: boolean;
    routing_decision?: string;
    actions_taken?: string[];
    quality_gate?: {
      evaluated?: boolean;
      item_sku?: string;
      passed?: boolean;
      violations?: Array<{ parameter: string; measured: number; min?: number; max?: number }>;
      measurements?: Array<{ parameter: string; measured: number; min?: number; max?: number; is_within_spec: boolean }>;
    };
    three_way_match?: {
      evaluated?: boolean;
      po_number?: string;
      passed?: boolean;
      qty_variance_pct?: number;
      price_variance_pct?: number;
      discrepancies?: Array<{ field: string; sku?: string; expected: number; actual: number; variance_pct: number; message?: string }>;
    };
    [key: string]: unknown;
  };
  confidence_score: number;
  status: OCRStatus;
  uploaded_by?: string | null;
  reviewed_by?: string | null;
  review_notes?: string | null;
  created_at: string;
  processed_at?: string | null;
}

export interface LabResult {
  id: number;
  parameter_name: string;
  measured_value: number;
  min_threshold?: number | null;
  max_threshold?: number | null;
  is_within_spec: boolean;
  tested_at: string;
}

export interface StockTransfer {
  id: number;
  batch_id: number;
  from_warehouse_id?: number | null;
  to_warehouse_id?: number | null;
  quantity: number;
  reason: string;
  performed_by: string;
  notes?: string | null;
  created_at: string;
}

export interface StockBatch {
  id: number;
  lot_number: string;
  item_id: number;
  warehouse_id: number;
  po_id?: number | null;
  ocr_document_id?: number | null;
  quantity: number;
  received_date: string;
  expiry_date: string;
  days_until_expiry: number;
  conformity_status: ConformityStatus;
  block_reason?: string | null;
  item?: Item | null;
  warehouse?: Warehouse | null;
  lab_results: LabResult[];
  transfers: StockTransfer[];
}

export interface SupplierInvoice {
  id: number;
  invoice_number: string;
  po_id: number;
  po_number?: string | null;
  supplier_name?: string | null;
  ocr_document_id?: number | null;
  invoice_date: string;
  due_date?: string | null;
  subtotal_amount: number;
  tax_amount: number;
  total_amount: number;
  match_status: InvoiceMatchStatus;
  payment_status: PaymentStatus;
  discrepancy_details?: Record<string, unknown> | null;
  created_at: string;
}

export interface Role {
  id: number;
  name: string;
  description?: string | null;
  permissions: Record<string, boolean | string[]>;
}

export interface AuthUser {
  id: number;
  email: string;
  full_name: string;
  department: string;
  is_active: boolean;
  role_id?: number | null;
  role?: Role | null;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  user: AuthUser;
}

export interface AuditLog {
  id: number;
  user_id?: number | null;
  actor_name: string;
  actor_role: string;
  department: string;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  summary: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface FEFOConsumeAllocation {
  batch_id: number;
  lot_number: string;
  expiry_date: string;
  consumed_quantity: number;
  remaining_quantity: number;
}

export interface FEFOConsumeResponse {
  item_id: number;
  sku: string;
  item_name: string;
  requested_quantity: number;
  consumed_quantity: number;
  allocations: FEFOConsumeAllocation[];
}

export interface LowStockAlert {
  item_id: number;
  sku: string;
  name: string;
  unit_of_measure: string;
  current_conforming_qty: number;
  min_stock_level: number;
  shortfall_qty: number;
  standard_unit_price: number;
}

export interface NavBadgeCounts {
  ocr_needs_review: number;
  blocked_batches: number;
  low_stock_items: number;
  invoices_pending: number;
}

export interface SupplierScorecard {
  supplier_id: number;
  supplier_code: string;
  supplier_name: string;
  country?: string | null;
  total_pos: number;
  total_spend: number;
  total_batches: number;
  conforming_batches: number;
  blocked_batches: number;
  quality_pass_rate: number;
  total_invoices: number;
  matched_invoices: number;
  discrepancy_invoices: number;
  invoice_accuracy_rate: number;
  overall_score: number;
  grade: "A" | "B" | "C" | "D";
}

export interface OCRTypeStat {
  doc_type: string;
  total: number;
  approved: number;
  needs_review: number;
  rejected: number;
  avg_confidence: number;
}

export interface WarehouseZoneStat {
  warehouse_type: string;
  batch_count: number;
  total_units: number;
  estimated_value: number;
}

export interface AnalyticsSummary {
  supplier_scorecards: SupplierScorecard[];
  ocr_by_type: OCRTypeStat[];
  warehouse_zones: WarehouseZoneStat[];
}

export interface DashboardSummary {
  pending_pos: number;
  total_pos: number;
  blocked_batches: number;
  total_active_batches: number;
  expiring_soon_batches: number;
  ocr_total_documents: number;
  ocr_needs_review: number;
  ocr_automation_rate: number;
  avg_ocr_confidence: number;
  invoices_pending_approval: number;
  invoices_matched: number;
  invoices_discrepancy: number;
  total_inventory_value: number;
  recent_documents: OCRDocument[];
  blocked_batch_alerts: StockBatch[];
}
