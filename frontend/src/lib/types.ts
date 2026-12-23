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
  custom_attributes?: Record<string, unknown>;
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
  custom_attributes?: Record<string, unknown>;
  quality_specs: QualitySpec[];
}

export interface Warehouse {
  id: number;
  code: string;
  name: string;
  warehouse_type: WarehouseType;
  location?: string | null;
  capacity_units?: number | null;
  custom_attributes?: Record<string, unknown>;
  is_active: boolean;
}

export interface WarehouseBin {
  id: number;
  warehouse_id: number;
  code: string;
  zone_name: string;
  aisle: string;
  rack: string;
  level: string;
  storage_condition: string;
  max_capacity_units: number;
  dock_distance_score: number;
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
  custom_attributes?: Record<string, unknown>;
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
    learned_corrections_applied?: string[];
    learned_corrections_recorded?: number;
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
  bin_id?: number | null;
  po_id?: number | null;
  ocr_document_id?: number | null;
  qc_stage_code?: string;
  parent_batch_ids?: number[];
  quantity: number;
  received_date: string;
  expiry_date: string;
  days_until_expiry: number;
  conformity_status: ConformityStatus;
  block_reason?: string | null;
  custom_attributes?: Record<string, unknown>;
  item?: Item | null;
  warehouse?: Warehouse | null;
  bin?: WarehouseBin | null;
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
  scf_account_code?: string;
  created_at: string;
}

export interface Customer {
  id: number;
  code: string;
  name: string;
  email?: string | null;
  city?: string | null;
  credit_limit: number;
  payment_terms_days: number;
  avg_payment_delay_days: number;
  custom_attributes?: Record<string, unknown>;
  is_active: boolean;
}

export interface CustomerInvoice {
  id: number;
  invoice_number: string;
  customer_id: number;
  customer_name?: string | null;
  invoice_date: string;
  due_date: string;
  subtotal_amount: number;
  tax_amount: number;
  total_amount: number;
  payment_status: PaymentStatus;
  scf_account_code: string;
  notes?: string | null;
  created_at: string;
}

export interface JournalEntry {
  id: number;
  entry_ref: string;
  entry_date: string;
  source_type: string;
  source_id?: number | null;
  scf_account: string;
  description: string;
  debit_amount: number;
  credit_amount: number;
  reconciled: boolean;
  created_at: string;
}

export interface OCRCorrection {
  id: number;
  ocr_document_id: number;
  supplier_id?: number | null;
  doc_type: string;
  field_name: string;
  raw_value: string;
  corrected_value: string;
  corrected_by: string;
  times_applied: number;
  created_at: string;
}

export interface DemandForecastItem {
  item_id: number;
  sku: string;
  item_name: string;
  unit_of_measure: string;
  current_stock: number;
  avg_daily_demand: number;
  seasonal_index: number;
  forecast_30d: number;
  forecast_60d: number;
  forecast_90d: number;
  supplier_lead_time_days: number;
  dynamic_reorder_point: number;
  days_of_cover: number;
  suggested_order_qty: number;
  estimated_order_cost: number;
  risk_level: "OK" | "WATCH" | "CRITICAL";
  monthly_history: Array<{ month: string; qty: number }>;
}

export interface CashFlowBucket {
  window: string;
  expected_inflow: number;
  expected_outflow: number;
  net_cash_flow: number;
  cumulative_net: number;
}

export interface CreditLimitAlert {
  customer_id: number;
  customer_name: string;
  open_receivables: number;
  credit_limit: number;
  utilization_pct: number;
  avg_payment_delay_days: number;
  recommendation: string;
}

export interface ForecastSummary {
  demand_forecasts: DemandForecastItem[];
  cash_flow_buckets: CashFlowBucket[];
  credit_alerts: CreditLimitAlert[];
  total_expected_inflow_90d: number;
  total_expected_outflow_90d: number;
  net_cash_90d: number;
}

export interface WhatIfRequest {
  price_shift_pct: number;
  lead_time_delay_days: number;
  demand_surge_pct: number;
  customer_delay_days: number;
}

export interface WhatIfResponse {
  extra_procurement_cost_90d: number;
  stockout_risk_skus: string[];
  projected_net_cash_90d: number;
  baseline_net_cash_90d: number;
  cash_delta: number;
  adjusted_forecasts: DemandForecastItem[];
}

export interface AnomalyFlag {
  id: string;
  category: string;
  severity: "LOW" | "MEDIUM" | "HIGH";
  risk_score: number;
  entity_type: string;
  entity_ref: string;
  title: string;
  explanation: string;
  recommended_action: string;
  amount_impact: number;
}

export interface AnomalySummary {
  overall_risk_index: number;
  high_risk_count: number;
  medium_risk_count: number;
  low_risk_count: number;
  anomalies: AnomalyFlag[];
  model_notes: string;
}

export type CustomFieldEntity =
  | "ITEM"
  | "SUPPLIER"
  | "STOCK_BATCH"
  | "PURCHASE_ORDER"
  | "CUSTOMER"
  | "WAREHOUSE";

export type CustomFieldType = "TEXT" | "NUMBER" | "BOOLEAN" | "DATE" | "SELECT";

export interface CustomFieldDefinition {
  id: number;
  entity_type: CustomFieldEntity;
  field_key: string;
  label: string;
  field_type: CustomFieldType;
  options: string[];
  unit?: string | null;
  is_required: boolean;
  show_in_table: boolean;
  allowed_edit_roles: string[];
  display_order: number;
  is_active: boolean;
  created_at: string;
}

export interface IndustryPreset {
  key: string;
  name: string;
  description: string;
  badge: string;
  field_count: number;
  sample_fields: string[];
}

export interface CompanyProfile {
  industry_profile: string;
  company_name: string;
  presets: IndustryPreset[];
}

export interface QCWorkflowStage {
  id: number;
  stage_code: string;
  stage_name: string;
  stage_order: number;
  applies_to_category: string;
  auto_quarantine: boolean;
  requires_lab_test: boolean;
  allowed_signoff_roles: string[];
  required_parameters: string[];
  description?: string | null;
  is_active: boolean;
  created_at: string;
}

export interface BinOccupancy {
  bin_id: number;
  warehouse_id: number;
  warehouse_code: string;
  warehouse_name: string;
  warehouse_type: string;
  code: string;
  zone_name: string;
  aisle: string;
  rack: string;
  level: string;
  storage_condition: string;
  dock_distance_score: number;
  max_capacity_units: number;
  used_units: number;
  fill_pct: number;
  status: "OPTIMAL" | "HIGH" | "OVER_CAPACITY" | "EMPTY";
  batches: Array<{
    id: number;
    lot_number: string;
    sku: string;
    item_name: string;
    quantity: number;
    uom: string;
    qc_stage_code: string;
    conformity_status: string;
    days_until_expiry: number;
  }>;
}

export interface StorageRecommendation {
  id: string;
  rec_type: string;
  priority: "HIGH" | "MEDIUM" | "LOW";
  batch_id: number;
  lot_number: string;
  item_sku: string;
  item_name: string;
  abc_class: string;
  current_bin_code?: string | null;
  recommended_bin_id?: number | null;
  recommended_bin_code?: string | null;
  title: string;
  reason: string;
  estimated_benefit: string;
}

export interface StorageOptimizationSummary {
  total_bins: number;
  avg_fill_pct: number;
  overcrowded_bins: number;
  recommendations_count: number;
  abc_breakdown: Record<string, number>;
  bins: BinOccupancy[];
  recommendations: StorageRecommendation[];
}

export interface GenealogyNode {
  batch_id: number;
  lot_number: string;
  item_sku: string;
  item_name: string;
  item_category: string;
  qc_stage_code: string;
  quantity: number;
  unit_of_measure: string;
  estimated_value: number;
  warehouse_code: string;
  warehouse_type: string;
  bin_code?: string | null;
  conformity_status: string;
  expiry_date: string;
  parent_batch_ids: number[];
  depth: number;
}

export interface GenealogyOriginPO {
  po_id: number;
  po_number: string;
  supplier_name: string;
  order_date: string;
  linked_lot_number: string;
}

export interface GenealogyImpactedCustomer {
  invoice_id: number;
  invoice_number: string;
  customer_id: number;
  customer_name: string;
  customer_email?: string | null;
  total_amount: number;
  invoice_date: string;
  linked_lot_numbers: string[];
}

export interface BatchGenealogy {
  focal_batch: GenealogyNode;
  origin_pos: GenealogyOriginPO[];
  upstream_batches: GenealogyNode[];
  downstream_batches: GenealogyNode[];
  impacted_customers: GenealogyImpactedCustomer[];
  recallable_batch_count: number;
  total_exposure_value: number;
}

export interface BatchRecallResponse {
  root_lot_number: string;
  reason: string;
  recalled_count: number;
  recalled_lot_numbers: string[];
  total_quarantined_value: number;
  impacted_customers: GenealogyImpactedCustomer[];
  blocking_zone_code: string;
}

export interface MLModelInfo {
  key: string;
  name: string;
  algorithm: string;
  artifact_file: string;
  dataset_profile: string;
  features: string[];
  metrics: Record<string, number>;
  status: string;
}

export interface MLRegistryStatus {
  trained_at: string;
  framework: string;
  models: MLModelInfo[];
}

export interface DraftAccrual {
  po_id: number;
  po_number: string;
  supplier_name: string;
  received_ht: number;
  invoiced_ht: number;
  accrual_ht: number;
  tva_44586: number;
  total_408_ttc: number;
  scf_expense_account: string;
  already_posted: boolean;
}

export interface PostAccrualsResponse {
  posted_count: number;
  posted_refs: string[];
  total_accrued_ttc: number;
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
