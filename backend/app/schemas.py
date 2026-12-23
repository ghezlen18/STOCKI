from datetime import date, datetime
from typing import Any, Optional
from pydantic import BaseModel, ConfigDict, Field

from app.models import (
    ConformityStatus,
    InvoiceMatchStatus,
    ItemCategory,
    OCRDocType,
    OCRStatus,
    POStatus,
    PaymentStatus,
    TransferReason,
    WarehouseType,
)


# ---------------------------------------------------------------------------
# Master Data Schemas
# ---------------------------------------------------------------------------

class SystemRuleRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    rule_key: str
    category: str
    label: str
    value: str
    value_type: str
    description: Optional[str] = None
    is_active: bool


class SystemRuleUpdate(BaseModel):
    value: str
    is_active: Optional[bool] = None


class OCRConfigRead(BaseModel):
    provider: str
    model: str
    base_url: str
    has_api_key: bool
    api_key_masked: Optional[str] = None
    readiness: dict[str, Any] = {}


class OCRConfigUpdate(BaseModel):
    provider: str
    model: Optional[str] = None
    base_url: Optional[str] = None
    api_key: Optional[str] = None  # Omit or empty to keep existing; pass "__CLEAR__" to remove


class OCRSelfTestResult(BaseModel):
    provider_used: str
    extraction_mode: str
    confidence_score: float
    latency_ms: int
    warnings: list[str] = []
    sample_file: str
    extracted_preview: dict[str, Any] = {}


class SupplierCreate(BaseModel):
    code: str
    name: str
    tax_id: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    country: Optional[str] = None
    payment_terms_days: int = 30
    custom_attributes: dict[str, Any] = Field(default_factory=dict)


class SupplierUpdate(BaseModel):
    name: Optional[str] = None
    tax_id: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    country: Optional[str] = None
    payment_terms_days: Optional[int] = None
    custom_attributes: Optional[dict[str, Any]] = None
    is_active: Optional[bool] = None


class SupplierRead(SupplierCreate):
    model_config = ConfigDict(from_attributes=True)
    id: int
    is_active: bool


class QualitySpecCreate(BaseModel):
    parameter_name: str
    unit: Optional[str] = None
    min_value: Optional[float] = None
    max_value: Optional[float] = None
    is_critical: bool = True


class QualitySpecRead(QualitySpecCreate):
    model_config = ConfigDict(from_attributes=True)
    id: int
    item_id: int


class ItemCreate(BaseModel):
    sku: str
    name: str
    category: ItemCategory = ItemCategory.RAW_MATERIAL
    unit_of_measure: str = "kg"
    standard_unit_price: float = 0.0
    min_brix: Optional[float] = None
    max_brix: Optional[float] = None
    min_ph: Optional[float] = None
    max_ph: Optional[float] = None
    max_moisture: Optional[float] = None
    shelf_life_days: int = 180
    min_stock_level: float = 100.0
    requires_coa: bool = True
    custom_attributes: dict[str, Any] = Field(default_factory=dict)


class ItemUpdate(BaseModel):
    name: Optional[str] = None
    category: Optional[ItemCategory] = None
    unit_of_measure: Optional[str] = None
    standard_unit_price: Optional[float] = None
    min_brix: Optional[float] = None
    max_brix: Optional[float] = None
    min_ph: Optional[float] = None
    max_ph: Optional[float] = None
    max_moisture: Optional[float] = None
    shelf_life_days: Optional[int] = None
    min_stock_level: Optional[float] = None
    requires_coa: Optional[bool] = None
    custom_attributes: Optional[dict[str, Any]] = None


class ItemRead(ItemCreate):
    model_config = ConfigDict(from_attributes=True)
    id: int
    quality_specs: list[QualitySpecRead] = []


class WarehouseCreate(BaseModel):
    code: str
    name: str
    warehouse_type: WarehouseType
    location: Optional[str] = None
    capacity_units: Optional[float] = None
    custom_attributes: dict[str, Any] = Field(default_factory=dict)


class WarehouseUpdate(BaseModel):
    name: Optional[str] = None
    location: Optional[str] = None
    capacity_units: Optional[float] = None
    custom_attributes: Optional[dict[str, Any]] = None
    is_active: Optional[bool] = None


class WarehouseRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    code: str
    name: str
    warehouse_type: WarehouseType
    location: Optional[str] = None
    capacity_units: Optional[float] = None
    custom_attributes: dict[str, Any] = Field(default_factory=dict)
    is_active: bool


class WarehouseBinCreate(BaseModel):
    warehouse_id: int
    code: str = Field(..., min_length=2, max_length=40)
    zone_name: str = "General Rack"
    aisle: str = "A1"
    rack: str = "R1"
    level: str = "L1"
    storage_condition: str = Field(
        "AMBIENT",
        pattern="^(AMBIENT|DRY_15_20C|COLD_2_8C|FROZEN|HAZMAT|QUARANTINE)$",
    )
    max_capacity_units: float = Field(2000.0, gt=0)
    dock_distance_score: int = Field(5, ge=1, le=10)


class WarehouseBinRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    warehouse_id: int
    code: str
    zone_name: str
    aisle: str
    rack: str
    level: str
    storage_condition: str
    max_capacity_units: float
    dock_distance_score: int
    is_active: bool


# ---------------------------------------------------------------------------
# Procurement & PO Schemas
# ---------------------------------------------------------------------------

class POItemCreate(BaseModel):
    item_id: int
    ordered_quantity: float
    unit_price: float


class POItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    item_id: int
    ordered_quantity: float
    received_quantity: float
    unit_price: float
    item: Optional[ItemRead] = None


class PurchaseOrderCreate(BaseModel):
    po_number: str
    supplier_id: int
    order_date: Optional[date] = None
    expected_delivery_date: Optional[date] = None
    currency: str = "DZD"
    notes: Optional[str] = None
    custom_attributes: dict[str, Any] = Field(default_factory=dict)
    items: list[POItemCreate] = Field(default_factory=list)


class PurchaseOrderRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    po_number: str
    supplier_id: int
    order_date: date
    expected_delivery_date: Optional[date] = None
    currency: str
    total_amount: float
    status: POStatus
    notes: Optional[str] = None
    custom_attributes: dict[str, Any] = Field(default_factory=dict)
    supplier: Optional[SupplierRead] = None
    items: list[POItemRead] = []


# ---------------------------------------------------------------------------
# OCR & HITL Review Schemas
# ---------------------------------------------------------------------------

class OCRDocumentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    po_id: Optional[int] = None
    po_number: Optional[str] = None
    doc_type: OCRDocType
    original_filename: str
    file_path: str
    mime_type: str
    ocr_provider: str
    extracted_json: dict[str, Any] = {}
    rule_evaluation_json: dict[str, Any] = {}
    confidence_score: float
    status: OCRStatus
    uploaded_by: Optional[str] = None
    reviewed_by: Optional[str] = None
    review_notes: Optional[str] = None
    created_at: datetime
    processed_at: Optional[datetime] = None


class OCRReviewRequest(BaseModel):
    action: str = Field(..., pattern="^(APPROVE|REJECT)$")
    extracted_json: dict[str, Any]
    po_id: Optional[int] = None
    reviewed_by: str = "QA Operator"
    review_notes: Optional[str] = None
    force_override_discrepancy: bool = False


# ---------------------------------------------------------------------------
# Inventory, Batches & Transfers Schemas
# ---------------------------------------------------------------------------

class StockTransferRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    batch_id: int
    from_warehouse_id: Optional[int] = None
    to_warehouse_id: Optional[int] = None
    quantity: float
    reason: TransferReason
    performed_by: str
    notes: Optional[str] = None
    created_at: datetime


class LabResultRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    parameter_name: str
    measured_value: float
    min_threshold: Optional[float] = None
    max_threshold: Optional[float] = None
    is_within_spec: bool
    tested_at: datetime


class StockBatchRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    lot_number: str
    item_id: int
    warehouse_id: int
    bin_id: Optional[int] = None
    po_id: Optional[int] = None
    ocr_document_id: Optional[int] = None
    qc_stage_code: str = "INCOMING_RAW"
    parent_batch_ids: list[int] = []
    quantity: float
    received_date: date
    expiry_date: date
    days_until_expiry: int = 0
    conformity_status: ConformityStatus
    block_reason: Optional[str] = None
    custom_attributes: dict[str, Any] = Field(default_factory=dict)
    item: Optional[ItemRead] = None
    warehouse: Optional[WarehouseRead] = None
    bin: Optional[WarehouseBinRead] = None
    lab_results: list[LabResultRead] = []
    transfers: list[StockTransferRead] = []


class BatchDispositionRequest(BaseModel):
    action: str = Field(..., pattern="^(RELEASE|RECYCLE|DESTROY)$")
    performed_by: str = "Quality Manager"
    notes: Optional[str] = None


class BatchTransferRequest(BaseModel):
    to_warehouse_id: int
    quantity: Optional[float] = None  # Omit to transfer entire batch
    notes: Optional[str] = None


class FEFOConsumeRequest(BaseModel):
    item_id: int
    quantity: float = Field(..., gt=0)
    production_ref: Optional[str] = None
    notes: Optional[str] = None


class FEFOConsumeAllocation(BaseModel):
    batch_id: int
    lot_number: str
    expiry_date: date
    consumed_quantity: float
    remaining_quantity: float


class FEFOConsumeResponse(BaseModel):
    item_id: int
    sku: str
    item_name: str
    requested_quantity: float
    consumed_quantity: float
    allocations: list[FEFOConsumeAllocation] = []


class LowStockAlert(BaseModel):
    item_id: int
    sku: str
    name: str
    unit_of_measure: str
    current_conforming_qty: float
    min_stock_level: float
    shortfall_qty: float
    standard_unit_price: float


class NavBadgeCounts(BaseModel):
    ocr_needs_review: int = 0
    blocked_batches: int = 0
    low_stock_items: int = 0
    invoices_pending: int = 0


class SupplierScorecard(BaseModel):
    supplier_id: int
    supplier_code: str
    supplier_name: str
    country: Optional[str] = None
    total_pos: int
    total_spend: float
    total_batches: int
    conforming_batches: int
    blocked_batches: int
    quality_pass_rate: float
    total_invoices: int
    matched_invoices: int
    discrepancy_invoices: int
    invoice_accuracy_rate: float
    overall_score: float
    grade: str


class OCRTypeStat(BaseModel):
    doc_type: str
    total: int
    approved: int
    needs_review: int
    rejected: int
    avg_confidence: float


class WarehouseZoneStat(BaseModel):
    warehouse_type: str
    batch_count: int
    total_units: float
    estimated_value: float


class AnalyticsSummary(BaseModel):
    supplier_scorecards: list[SupplierScorecard] = []
    ocr_by_type: list[OCRTypeStat] = []
    warehouse_zones: list[WarehouseZoneStat] = []


# ---------------------------------------------------------------------------
# Finance Schemas
# ---------------------------------------------------------------------------

class SupplierInvoiceRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    invoice_number: str
    po_id: int
    po_number: Optional[str] = None
    supplier_name: Optional[str] = None
    ocr_document_id: Optional[int] = None
    invoice_date: date
    due_date: Optional[date] = None
    subtotal_amount: float
    tax_amount: float
    total_amount: float
    match_status: InvoiceMatchStatus
    payment_status: PaymentStatus
    discrepancy_details: Optional[dict[str, Any]] = None
    scf_account_code: str = "601"
    created_at: datetime


class CustomerCreate(BaseModel):
    code: str
    name: str
    email: Optional[str] = None
    city: Optional[str] = None
    credit_limit: float = 5000000.0
    payment_terms_days: int = 30
    avg_payment_delay_days: int = 0
    custom_attributes: dict[str, Any] = Field(default_factory=dict)


class CustomerRead(CustomerCreate):
    model_config = ConfigDict(from_attributes=True)
    id: int
    is_active: bool


class CustomerInvoiceCreate(BaseModel):
    invoice_number: str
    customer_id: int
    due_date: date
    subtotal_amount: float
    shipped_batch_ids: list[int] = Field(default_factory=list)
    notes: Optional[str] = None


class CustomerInvoiceRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    invoice_number: str
    customer_id: int
    customer_name: Optional[str] = None
    invoice_date: date
    due_date: date
    subtotal_amount: float
    tax_amount: float
    total_amount: float
    payment_status: PaymentStatus
    scf_account_code: str
    shipped_batch_ids: list[int] = []
    notes: Optional[str] = None
    created_at: datetime


class JournalEntryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    entry_ref: str
    entry_date: date
    source_type: str
    source_id: Optional[int] = None
    scf_account: str
    description: str
    debit_amount: float
    credit_amount: float
    reconciled: bool
    created_at: datetime


class OCRCorrectionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    ocr_document_id: int
    supplier_id: Optional[int] = None
    doc_type: str
    field_name: str
    raw_value: str
    corrected_value: str
    corrected_by: str
    times_applied: int
    created_at: datetime


class DemandForecastItem(BaseModel):
    item_id: int
    sku: str
    item_name: str
    unit_of_measure: str
    current_stock: float
    avg_daily_demand: float
    seasonal_index: float
    forecast_30d: float
    forecast_60d: float
    forecast_90d: float
    supplier_lead_time_days: int
    dynamic_reorder_point: float
    days_of_cover: float
    suggested_order_qty: float
    estimated_order_cost: float
    risk_level: str  # OK | WATCH | CRITICAL
    monthly_history: list[dict[str, Any]] = []


class CashFlowBucket(BaseModel):
    window: str  # 0-30d, 31-60d, 61-90d
    expected_inflow: float
    expected_outflow: float
    net_cash_flow: float
    cumulative_net: float


class CreditLimitAlert(BaseModel):
    customer_id: int
    customer_name: str
    open_receivables: float
    credit_limit: float
    utilization_pct: float
    avg_payment_delay_days: int
    recommendation: str


class ForecastSummary(BaseModel):
    demand_forecasts: list[DemandForecastItem] = []
    cash_flow_buckets: list[CashFlowBucket] = []
    credit_alerts: list[CreditLimitAlert] = []
    total_expected_inflow_90d: float = 0.0
    total_expected_outflow_90d: float = 0.0
    net_cash_90d: float = 0.0


class WhatIfRequest(BaseModel):
    price_shift_pct: float = 0.0
    lead_time_delay_days: int = 0
    demand_surge_pct: float = 0.0
    customer_delay_days: int = 0


class WhatIfResponse(BaseModel):
    extra_procurement_cost_90d: float
    stockout_risk_skus: list[str] = []
    projected_net_cash_90d: float
    baseline_net_cash_90d: float
    cash_delta: float
    adjusted_forecasts: list[DemandForecastItem] = []


class AnomalyFlag(BaseModel):
    id: str
    category: str  # PRICE_OUTLIER | DUPLICATE_INVOICE | SOD_VIOLATION | SPLIT_PO | QUALITY_DRIFT | CREDIT_RISK
    severity: str  # LOW | MEDIUM | HIGH
    risk_score: int  # 0 - 100
    entity_type: str
    entity_ref: str
    title: str
    explanation: str
    recommended_action: str
    amount_impact: Optional[float] = None


class AnomalySummary(BaseModel):
    overall_risk_index: int
    high_risk_count: int
    medium_risk_count: int
    low_risk_count: int
    anomalies: list[AnomalyFlag] = []
    model_notes: str = ""


class InvoicePaymentAction(BaseModel):
    payment_status: PaymentStatus
    notes: Optional[str] = None


# ---------------------------------------------------------------------------
# Auth, RBAC & Audit Trail Schemas
# ---------------------------------------------------------------------------

class RoleRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    description: Optional[str] = None
    permissions: dict[str, Any] = {}


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str
    full_name: str
    department: str
    is_active: bool
    role_id: Optional[int] = None
    role: Optional[RoleRead] = None


class UserCreate(BaseModel):
    email: str
    full_name: str
    department: str
    password: str
    role_id: int


class UserUpdate(BaseModel):
    full_name: Optional[str] = None
    department: Optional[str] = None
    role_id: Optional[int] = None
    is_active: Optional[bool] = None
    password: Optional[str] = None


class LoginRequest(BaseModel):
    email: str
    password: str


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserRead


class AuditLogRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    user_id: Optional[int] = None
    actor_name: str
    actor_role: str
    department: str
    action: str
    entity_type: str
    entity_id: Optional[str] = None
    summary: str
    details: dict[str, Any] = {}
    created_at: datetime


# ---------------------------------------------------------------------------
# Dashboard KPI Schema
# ---------------------------------------------------------------------------

class DashboardSummary(BaseModel):
    pending_pos: int
    total_pos: int
    blocked_batches: int
    total_active_batches: int
    expiring_soon_batches: int
    ocr_total_documents: int
    ocr_needs_review: int
    ocr_automation_rate: float
    avg_ocr_confidence: float
    invoices_pending_approval: int
    invoices_matched: int
    invoices_discrepancy: int
    total_inventory_value: float
    recent_documents: list[OCRDocumentRead] = []
    blocked_batch_alerts: list[StockBatchRead] = []


# ---------------------------------------------------------------------------
# Multi-Industry Extensible Schema Studio Schemas
# ---------------------------------------------------------------------------

VALID_ENTITY_TYPES = ("ITEM", "SUPPLIER", "STOCK_BATCH", "PURCHASE_ORDER", "CUSTOMER", "WAREHOUSE")
VALID_FIELD_TYPES = ("TEXT", "NUMBER", "BOOLEAN", "DATE", "SELECT")


class CustomFieldCreate(BaseModel):
    entity_type: str = Field(..., pattern="^(ITEM|SUPPLIER|STOCK_BATCH|PURCHASE_ORDER|CUSTOMER|WAREHOUSE)$")
    field_key: str = Field(..., min_length=2, max_length=64, pattern="^[a-z][a-z0-9_]*$")
    label: str = Field(..., min_length=1, max_length=120)
    field_type: str = Field("TEXT", pattern="^(TEXT|NUMBER|BOOLEAN|DATE|SELECT)$")
    options: list[str] = Field(default_factory=list)
    unit: Optional[str] = None
    is_required: bool = False
    show_in_table: bool = True
    allowed_edit_roles: list[str] = Field(default_factory=lambda: ["ADMIN", "DEPARTMENT_HEAD"])
    display_order: int = 0


class CustomFieldUpdate(BaseModel):
    label: Optional[str] = None
    field_type: Optional[str] = Field(None, pattern="^(TEXT|NUMBER|BOOLEAN|DATE|SELECT)$")
    options: Optional[list[str]] = None
    unit: Optional[str] = None
    is_required: Optional[bool] = None
    show_in_table: Optional[bool] = None
    allowed_edit_roles: Optional[list[str]] = None
    display_order: Optional[int] = None
    is_active: Optional[bool] = None


class CustomFieldRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    entity_type: str
    field_key: str
    label: str
    field_type: str
    options: list[str] = []
    unit: Optional[str] = None
    is_required: bool
    show_in_table: bool
    allowed_edit_roles: list[str] = []
    display_order: int
    is_active: bool
    created_at: datetime


class BatchAttributesUpdate(BaseModel):
    custom_attributes: dict[str, Any] = Field(default_factory=dict)


class IndustryPresetRead(BaseModel):
    key: str
    name: str
    description: str
    badge: str
    field_count: int
    sample_fields: list[str] = []


class ApplyPresetRequest(BaseModel):
    preset_key: str
    replace_existing: bool = False


class CompanyProfileRead(BaseModel):
    industry_profile: str
    company_name: str
    presets: list[IndustryPresetRead] = []


# ---------------------------------------------------------------------------
# Customizable Multi-Stage QC & Production Workflow + Storage Optimizer
# ---------------------------------------------------------------------------

class QCWorkflowStageCreate(BaseModel):
    stage_code: str = Field(..., min_length=2, max_length=48, pattern="^[A-Z][A-Z0-9_]*$")
    stage_name: str = Field(..., min_length=2, max_length=120)
    stage_order: int = 1
    applies_to_category: str = Field(
        "ANY",
        pattern="^(RAW_MATERIAL|SEMI_FINISHED|FINISHED_GOOD|PACKAGING|CONSUMABLE|ANY)$",
    )
    auto_quarantine: bool = True
    requires_lab_test: bool = True
    allowed_signoff_roles: list[str] = Field(default_factory=lambda: ["ADMIN", "QUALITY_LAB"])
    required_parameters: list[str] = Field(default_factory=list)
    description: Optional[str] = None


class QCWorkflowStageUpdate(BaseModel):
    stage_name: Optional[str] = None
    stage_order: Optional[int] = None
    applies_to_category: Optional[str] = None
    auto_quarantine: Optional[bool] = None
    requires_lab_test: Optional[bool] = None
    allowed_signoff_roles: Optional[list[str]] = None
    required_parameters: Optional[list[str]] = None
    description: Optional[str] = None
    is_active: Optional[bool] = None


class QCWorkflowStageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    stage_code: str
    stage_name: str
    stage_order: int
    applies_to_category: str
    auto_quarantine: bool
    requires_lab_test: bool
    allowed_signoff_roles: list[str] = []
    required_parameters: list[str] = []
    description: Optional[str] = None
    is_active: bool
    created_at: datetime


class ProduceStageInput(BaseModel):
    batch_id: int
    quantity: float = Field(..., gt=0)


class ProduceStageRequest(BaseModel):
    output_item_id: int
    output_lot_number: str = Field(..., min_length=2, max_length=80)
    output_quantity: float = Field(..., gt=0)
    qc_stage_code: str
    work_order_ref: Optional[str] = None
    inputs: list[ProduceStageInput] = Field(default_factory=list)
    notes: Optional[str] = None


class BatchInspectRequest(BaseModel):
    measurements: dict[str, float] = Field(default_factory=dict)
    notes: Optional[str] = None
    force_release: bool = False


class AssignBinRequest(BaseModel):
    batch_id: int
    target_bin_id: int
    notes: Optional[str] = None


class BinOccupancyRead(BaseModel):
    bin_id: int
    warehouse_id: int
    warehouse_code: str
    warehouse_name: str
    warehouse_type: str
    code: str
    zone_name: str
    aisle: str
    rack: str
    level: str
    storage_condition: str
    dock_distance_score: int
    max_capacity_units: float
    used_units: float
    fill_pct: float
    status: str  # OPTIMAL | HIGH | OVER_CAPACITY | EMPTY
    batches: list[dict[str, Any]] = []


class StorageRecommendation(BaseModel):
    id: str
    rec_type: str  # VELOCITY_REBALANCE | BUFFER_PUTAWAY | CONDITION_MISMATCH | EXPIRY_WASTE_RISK | OVER_CAPACITY
    priority: str  # HIGH | MEDIUM | LOW
    batch_id: int
    lot_number: str
    item_sku: str
    item_name: str
    abc_class: str
    current_bin_code: Optional[str] = None
    recommended_bin_id: Optional[int] = None
    recommended_bin_code: Optional[str] = None
    title: str
    reason: str
    estimated_benefit: str


class StorageOptimizationSummary(BaseModel):
    total_bins: int
    avg_fill_pct: float
    overcrowded_bins: int
    recommendations_count: int
    abc_breakdown: dict[str, int] = {}
    bins: list[BinOccupancyRead] = []
    recommendations: list[StorageRecommendation] = []


# ---------------------------------------------------------------------------
# Batch Genealogy & 1-Click GMP Recall Schemas
# ---------------------------------------------------------------------------

class GenealogyNodeRead(BaseModel):
    batch_id: int
    lot_number: str
    item_sku: str
    item_name: str
    item_category: str
    qc_stage_code: str
    quantity: float
    unit_of_measure: str
    estimated_value: float
    warehouse_code: str
    warehouse_type: str
    bin_code: Optional[str] = None
    conformity_status: str
    expiry_date: date
    parent_batch_ids: list[int] = []
    depth: int = 0  # negative = upstream ancestor, 0 = focal lot, positive = downstream child


class GenealogyOriginPO(BaseModel):
    po_id: int
    po_number: str
    supplier_name: str
    order_date: date
    linked_lot_number: str


class GenealogyImpactedCustomer(BaseModel):
    invoice_id: int
    invoice_number: str
    customer_id: int
    customer_name: str
    customer_email: Optional[str] = None
    total_amount: float
    invoice_date: date
    linked_lot_numbers: list[str] = []


class BatchGenealogyRead(BaseModel):
    focal_batch: GenealogyNodeRead
    origin_pos: list[GenealogyOriginPO] = []
    upstream_batches: list[GenealogyNodeRead] = []
    downstream_batches: list[GenealogyNodeRead] = []
    impacted_customers: list[GenealogyImpactedCustomer] = []
    recallable_batch_count: int = 0
    total_exposure_value: float = 0.0


class BatchRecallRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)
    include_current: bool = True


class BatchRecallResponse(BaseModel):
    root_lot_number: str
    reason: str
    recalled_count: int
    recalled_lot_numbers: list[str] = []
    total_quarantined_value: float = 0.0
    impacted_customers: list[GenealogyImpactedCustomer] = []
    blocking_zone_code: str


# ---------------------------------------------------------------------------
# Trained Scikit-Learn ML Model Registry & Algerian SCF 408 Accruals
# ---------------------------------------------------------------------------

class MLModelInfoRead(BaseModel):
    key: str
    name: str
    algorithm: str
    artifact_file: str
    dataset_profile: str
    features: list[str] = []
    metrics: dict[str, Any] = {}
    status: str


class MLRegistryStatusRead(BaseModel):
    trained_at: str
    framework: str
    models: list[MLModelInfoRead] = []


class DraftAccrualRead(BaseModel):
    po_id: int
    po_number: str
    supplier_name: str
    received_ht: float
    invoiced_ht: float
    accrual_ht: float
    tva_44586: float
    total_408_ttc: float
    scf_expense_account: str
    already_posted: bool


class PostAccrualsRequest(BaseModel):
    po_ids: Optional[list[int]] = None  # Omit to post all pending draft accruals


class PostAccrualsResponse(BaseModel):
    posted_count: int
    posted_refs: list[str] = []
    total_accrued_ttc: float = 0.0

