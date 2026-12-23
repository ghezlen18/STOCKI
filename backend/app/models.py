import enum
from datetime import datetime, date
from typing import Optional

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


# ---------------------------------------------------------------------------
# Enums
# ---------------------------------------------------------------------------

class WarehouseType(str, enum.Enum):
    MAIN = "MAIN"
    BUFFER = "BUFFER"
    BLOCKING_ZONE = "BLOCKING_ZONE"


class ItemCategory(str, enum.Enum):
    RAW_MATERIAL = "RAW_MATERIAL"
    SEMI_FINISHED = "SEMI_FINISHED"
    PACKAGING = "PACKAGING"
    FINISHED_GOOD = "FINISHED_GOOD"
    CONSUMABLE = "CONSUMABLE"


class POStatus(str, enum.Enum):
    DRAFT = "DRAFT"
    ISSUED = "ISSUED"
    PARTIALLY_RECEIVED = "PARTIALLY_RECEIVED"
    RECEIVED = "RECEIVED"
    DISCREPANCY = "DISCREPANCY"
    CLOSED = "CLOSED"
    CANCELLED = "CANCELLED"


class OCRDocType(str, enum.Enum):
    PURCHASE_ORDER = "PURCHASE_ORDER"
    INVOICE = "INVOICE"
    DELIVERY_NOTE = "DELIVERY_NOTE"
    COA = "COA"
    CUSTOMS = "CUSTOMS"


class OCRStatus(str, enum.Enum):
    PROCESSING = "PROCESSING"
    NEEDS_REVIEW = "NEEDS_REVIEW"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"


class ConformityStatus(str, enum.Enum):
    CONFORMING = "CONFORMING"
    BLOCKED = "BLOCKED"
    DESTROYED = "DESTROYED"
    RECYCLED = "RECYCLED"


class TransferReason(str, enum.Enum):
    RECEIPT = "RECEIPT"
    QUALITY_BLOCK = "QUALITY_BLOCK"
    QUALITY_RELEASE = "QUALITY_RELEASE"
    RECYCLE = "RECYCLE"
    DESTROY = "DESTROY"
    INTERNAL_MOVE = "INTERNAL_MOVE"
    CONSUMPTION = "CONSUMPTION"


class InvoiceMatchStatus(str, enum.Enum):
    PENDING = "PENDING"
    MATCHED = "MATCHED"
    DISCREPANCY = "DISCREPANCY"


class PaymentStatus(str, enum.Enum):
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    PAID = "PAID"
    ON_HOLD = "ON_HOLD"


# ---------------------------------------------------------------------------
# Core Auth & Configurable Rules (Industry-Agnostic)
# ---------------------------------------------------------------------------

class Role(Base):
    __tablename__ = "roles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    description: Mapped[Optional[str]] = mapped_column(String(255))
    permissions: Mapped[dict] = mapped_column(JSON, default=dict)

    users: Mapped[list["User"]] = relationship(back_populates="role")


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(160), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    department: Mapped[str] = mapped_column(String(80), default="General")
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    role_id: Mapped[Optional[int]] = mapped_column(ForeignKey("roles.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    role: Mapped[Optional["Role"]] = relationship(back_populates="users")


class AuditLog(Base):
    """Immutable compliance audit trail tracking all ERP user & rules-engine actions."""
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    actor_name: Mapped[str] = mapped_column(String(120), nullable=False)
    actor_role: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    department: Mapped[str] = mapped_column(String(80), default="System", index=True)
    action: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    entity_type: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    entity_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    summary: Mapped[str] = mapped_column(String(300), nullable=False)
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), index=True)


class SystemRule(Base):
    """Database-driven management rules (règles de gestion) keeping the ERP industry-agnostic."""
    __tablename__ = "system_rules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    rule_key: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(64), nullable=False)  # MATCHING, QUALITY, OCR, INVENTORY
    label: Mapped[str] = mapped_column(String(150), nullable=False)
    value: Mapped[str] = mapped_column(String(255), nullable=False)
    value_type: Mapped[str] = mapped_column(String(32), default="float")  # float, int, bool, string
    description: Mapped[Optional[str]] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())


# ---------------------------------------------------------------------------
# Master Data: Suppliers, Items, Quality Specs, Warehouses
# ---------------------------------------------------------------------------

class Supplier(Base):
    __tablename__ = "suppliers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    tax_id: Mapped[Optional[str]] = mapped_column(String(64))
    email: Mapped[Optional[str]] = mapped_column(String(160))
    phone: Mapped[Optional[str]] = mapped_column(String(64))
    country: Mapped[Optional[str]] = mapped_column(String(80))
    payment_terms_days: Mapped[int] = mapped_column(Integer, default=30)
    custom_attributes: Mapped[dict] = mapped_column(JSON, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    purchase_orders: Mapped[list["PurchaseOrder"]] = relationship(back_populates="supplier")


class Item(Base):
    __tablename__ = "items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    sku: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    category: Mapped[ItemCategory] = mapped_column(
        Enum(ItemCategory), default=ItemCategory.RAW_MATERIAL, nullable=False
    )
    unit_of_measure: Mapped[str] = mapped_column(String(24), default="kg")
    standard_unit_price: Mapped[float] = mapped_column(Float, default=0.0)

    # Built-in core quality specification columns
    min_brix: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    max_brix: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    min_ph: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    max_ph: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    max_moisture: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    shelf_life_days: Mapped[int] = mapped_column(Integer, default=180)
    min_stock_level: Mapped[float] = mapped_column(Float, default=100.0)
    requires_coa: Mapped[bool] = mapped_column(Boolean, default=True)
    custom_attributes: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    quality_specs: Mapped[list["QualitySpec"]] = relationship(
        back_populates="item", cascade="all, delete-orphan"
    )
    po_items: Mapped[list["POItem"]] = relationship(back_populates="item")
    stock_batches: Mapped[list["StockBatch"]] = relationship(back_populates="item")


class QualitySpec(Base):
    """Extensible per-item quality parameters for any industry (viscosity, density, purity, etc.)."""
    __tablename__ = "quality_specs"
    __table_args__ = (UniqueConstraint("item_id", "parameter_name", name="uq_item_param"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id", ondelete="CASCADE"), nullable=False, index=True)
    parameter_name: Mapped[str] = mapped_column(String(80), nullable=False)  # e.g., brix, ph, moisture, viscosity
    unit: Mapped[Optional[str]] = mapped_column(String(32))
    min_value: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    max_value: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    is_critical: Mapped[bool] = mapped_column(Boolean, default=True)

    item: Mapped["Item"] = relationship(back_populates="quality_specs")


class Warehouse(Base):
    __tablename__ = "warehouses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    warehouse_type: Mapped[WarehouseType] = mapped_column(Enum(WarehouseType), nullable=False, index=True)
    location: Mapped[Optional[str]] = mapped_column(String(160))
    capacity_units: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    custom_attributes: Mapped[dict] = mapped_column(JSON, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    stock_batches: Mapped[list["StockBatch"]] = relationship(back_populates="warehouse")
    bins: Mapped[list["WarehouseBin"]] = relationship(
        back_populates="warehouse", cascade="all, delete-orphan"
    )


class WarehouseBin(Base):
    """Physical storage bin/slot inside a warehouse for smart slotting & space optimization."""
    __tablename__ = "warehouse_bins"
    __table_args__ = (UniqueConstraint("warehouse_id", "code", name="uq_warehouse_bin_code"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    warehouse_id: Mapped[int] = mapped_column(ForeignKey("warehouses.id", ondelete="CASCADE"), nullable=False, index=True)
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    zone_name: Mapped[str] = mapped_column(String(80), default="General Rack")
    aisle: Mapped[str] = mapped_column(String(24), default="A1")
    rack: Mapped[str] = mapped_column(String(24), default="R1")
    level: Mapped[str] = mapped_column(String(24), default="L1")
    storage_condition: Mapped[str] = mapped_column(String(32), default="AMBIENT")  # AMBIENT | DRY_15_20C | COLD_2_8C | FROZEN | HAZMAT | QUARANTINE
    max_capacity_units: Mapped[float] = mapped_column(Float, default=2000.0)
    dock_distance_score: Mapped[int] = mapped_column(Integer, default=5)  # 1 (closest to dock) .. 10 (deepest rack)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    warehouse: Mapped["Warehouse"] = relationship(back_populates="bins")
    stock_batches: Mapped[list["StockBatch"]] = relationship(back_populates="bin")


# ---------------------------------------------------------------------------
# Procurement & OCR Documents
# ---------------------------------------------------------------------------

class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    po_number: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"), nullable=False, index=True)
    order_date: Mapped[date] = mapped_column(Date, default=date.today)
    expected_delivery_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    currency: Mapped[str] = mapped_column(String(8), default="DZD")
    total_amount: Mapped[float] = mapped_column(Float, default=0.0)
    status: Mapped[POStatus] = mapped_column(Enum(POStatus), default=POStatus.ISSUED, index=True)
    notes: Mapped[Optional[str]] = mapped_column(Text)
    custom_attributes: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    supplier: Mapped["Supplier"] = relationship(back_populates="purchase_orders")
    items: Mapped[list["POItem"]] = relationship(back_populates="purchase_order", cascade="all, delete-orphan")
    ocr_documents: Mapped[list["OCRDocument"]] = relationship(back_populates="purchase_order")
    invoices: Mapped[list["SupplierInvoice"]] = relationship(back_populates="purchase_order")


class POItem(Base):
    __tablename__ = "po_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    po_id: Mapped[int] = mapped_column(ForeignKey("purchase_orders.id", ondelete="CASCADE"), nullable=False, index=True)
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False, index=True)
    ordered_quantity: Mapped[float] = mapped_column(Float, nullable=False)
    received_quantity: Mapped[float] = mapped_column(Float, default=0.0)
    unit_price: Mapped[float] = mapped_column(Float, nullable=False)

    purchase_order: Mapped["PurchaseOrder"] = relationship(back_populates="items")
    item: Mapped["Item"] = relationship(back_populates="po_items")


class OCRDocument(Base):
    __tablename__ = "ocr_documents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    po_id: Mapped[Optional[int]] = mapped_column(ForeignKey("purchase_orders.id"), nullable=True, index=True)
    doc_type: Mapped[OCRDocType] = mapped_column(Enum(OCRDocType), nullable=False, index=True)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    file_path: Mapped[str] = mapped_column(String(500), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(120), default="application/pdf")
    ocr_provider: Mapped[str] = mapped_column(String(64), default="hybrid")
    raw_extracted_json: Mapped[dict] = mapped_column(JSON, default=dict)
    extracted_json: Mapped[dict] = mapped_column(JSON, default=dict)
    rule_evaluation_json: Mapped[dict] = mapped_column(JSON, default=dict)
    confidence_score: Mapped[float] = mapped_column(Float, default=0.0)
    status: Mapped[OCRStatus] = mapped_column(Enum(OCRStatus), default=OCRStatus.PROCESSING, index=True)
    uploaded_by: Mapped[Optional[str]] = mapped_column(String(120))
    reviewed_by: Mapped[Optional[str]] = mapped_column(String(120))
    review_notes: Mapped[Optional[str]] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    processed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    purchase_order: Mapped[Optional["PurchaseOrder"]] = relationship(back_populates="ocr_documents")
    lab_results: Mapped[list["LabResult"]] = relationship(back_populates="ocr_document")


# ---------------------------------------------------------------------------
# Inventory, Traceability & Quality Lab Results
# ---------------------------------------------------------------------------

class StockBatch(Base):
    __tablename__ = "stock_batches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    lot_number: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False, index=True)
    warehouse_id: Mapped[int] = mapped_column(ForeignKey("warehouses.id"), nullable=False, index=True)
    bin_id: Mapped[Optional[int]] = mapped_column(ForeignKey("warehouse_bins.id"), nullable=True, index=True)
    po_id: Mapped[Optional[int]] = mapped_column(ForeignKey("purchase_orders.id"), nullable=True)
    ocr_document_id: Mapped[Optional[int]] = mapped_column(ForeignKey("ocr_documents.id"), nullable=True)
    qc_stage_code: Mapped[str] = mapped_column(String(48), default="INCOMING_RAW", index=True)
    parent_batch_ids: Mapped[list] = mapped_column(JSON, default=list)
    quantity: Mapped[float] = mapped_column(Float, nullable=False)
    received_date: Mapped[date] = mapped_column(Date, default=date.today)
    expiry_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    conformity_status: Mapped[ConformityStatus] = mapped_column(
        Enum(ConformityStatus), default=ConformityStatus.CONFORMING, index=True
    )
    block_reason: Mapped[Optional[str]] = mapped_column(Text)
    custom_attributes: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    item: Mapped["Item"] = relationship(back_populates="stock_batches")
    warehouse: Mapped["Warehouse"] = relationship(back_populates="stock_batches")
    bin: Mapped[Optional["WarehouseBin"]] = relationship(back_populates="stock_batches")
    transfers: Mapped[list["StockTransfer"]] = relationship(
        back_populates="stock_batch", cascade="all, delete-orphan"
    )
    lab_results: Mapped[list["LabResult"]] = relationship(back_populates="stock_batch")


class StockTransfer(Base):
    __tablename__ = "stock_transfers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    batch_id: Mapped[int] = mapped_column(ForeignKey("stock_batches.id", ondelete="CASCADE"), nullable=False, index=True)
    from_warehouse_id: Mapped[Optional[int]] = mapped_column(ForeignKey("warehouses.id"), nullable=True)
    to_warehouse_id: Mapped[Optional[int]] = mapped_column(ForeignKey("warehouses.id"), nullable=True)
    quantity: Mapped[float] = mapped_column(Float, nullable=False)
    reason: Mapped[TransferReason] = mapped_column(Enum(TransferReason), nullable=False)
    performed_by: Mapped[str] = mapped_column(String(120), default="RULES_ENGINE")
    notes: Mapped[Optional[str]] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    stock_batch: Mapped["StockBatch"] = relationship(back_populates="transfers")


class LabResult(Base):
    __tablename__ = "lab_results"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    ocr_document_id: Mapped[Optional[int]] = mapped_column(ForeignKey("ocr_documents.id"), nullable=True, index=True)
    batch_id: Mapped[Optional[int]] = mapped_column(ForeignKey("stock_batches.id"), nullable=True, index=True)
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False, index=True)
    parameter_name: Mapped[str] = mapped_column(String(80), nullable=False)
    measured_value: Mapped[float] = mapped_column(Float, nullable=False)
    min_threshold: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    max_threshold: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    is_within_spec: Mapped[bool] = mapped_column(Boolean, nullable=False)
    tested_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    ocr_document: Mapped[Optional["OCRDocument"]] = relationship(back_populates="lab_results")
    stock_batch: Mapped[Optional["StockBatch"]] = relationship(back_populates="lab_results")


# ---------------------------------------------------------------------------
# Finance: Supplier Invoices & 3-Way Match Tracking
# ---------------------------------------------------------------------------

class SupplierInvoice(Base):
    __tablename__ = "supplier_invoices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    invoice_number: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    po_id: Mapped[int] = mapped_column(ForeignKey("purchase_orders.id"), nullable=False, index=True)
    ocr_document_id: Mapped[Optional[int]] = mapped_column(ForeignKey("ocr_documents.id"), nullable=True)
    invoice_date: Mapped[date] = mapped_column(Date, default=date.today)
    due_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    subtotal_amount: Mapped[float] = mapped_column(Float, default=0.0)
    tax_amount: Mapped[float] = mapped_column(Float, default=0.0)
    total_amount: Mapped[float] = mapped_column(Float, nullable=False)
    match_status: Mapped[InvoiceMatchStatus] = mapped_column(
        Enum(InvoiceMatchStatus), default=InvoiceMatchStatus.PENDING, index=True
    )
    payment_status: Mapped[PaymentStatus] = mapped_column(
        Enum(PaymentStatus), default=PaymentStatus.PENDING, index=True
    )
    discrepancy_details: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    scf_account_code: Mapped[str] = mapped_column(String(32), default="601")
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    purchase_order: Mapped["PurchaseOrder"] = relationship(back_populates="invoices")


# ---------------------------------------------------------------------------
# AI Active Learning (HITL Corrections), AR (Customers) & Algerian SCF Subledger
# ---------------------------------------------------------------------------

class OCRCorrection(Base):
    """Stores human HITL edits so MRIGLA automatically learns supplier-specific OCR corrections."""
    __tablename__ = "ocr_corrections"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    ocr_document_id: Mapped[int] = mapped_column(ForeignKey("ocr_documents.id", ondelete="CASCADE"), nullable=False, index=True)
    supplier_id: Mapped[Optional[int]] = mapped_column(ForeignKey("suppliers.id"), nullable=True, index=True)
    doc_type: Mapped[str] = mapped_column(String(32), nullable=False)
    field_name: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    raw_value: Mapped[str] = mapped_column(String(255), nullable=False)
    corrected_value: Mapped[str] = mapped_column(String(255), nullable=False)
    corrected_by: Mapped[str] = mapped_column(String(120), default="Operator")
    times_applied: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class Customer(Base):
    """B2B Customers for Accounts Receivable (AR) & Cash-Flow Forecasting."""
    __tablename__ = "customers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    email: Mapped[Optional[str]] = mapped_column(String(160))
    city: Mapped[Optional[str]] = mapped_column(String(80))
    credit_limit: Mapped[float] = mapped_column(Float, default=5000000.0)
    payment_terms_days: Mapped[int] = mapped_column(Integer, default=30)
    avg_payment_delay_days: Mapped[int] = mapped_column(Integer, default=0)
    custom_attributes: Mapped[dict] = mapped_column(JSON, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    invoices: Mapped[list["CustomerInvoice"]] = relationship(back_populates="customer")


class CustomerInvoice(Base):
    """Accounts Receivable (AR) invoices for cash-inflow forecasting & credit-limit monitoring."""
    __tablename__ = "customer_invoices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    invoice_number: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"), nullable=False, index=True)
    invoice_date: Mapped[date] = mapped_column(Date, default=date.today)
    due_date: Mapped[date] = mapped_column(Date, nullable=False)
    subtotal_amount: Mapped[float] = mapped_column(Float, default=0.0)
    tax_amount: Mapped[float] = mapped_column(Float, default=0.0)
    total_amount: Mapped[float] = mapped_column(Float, nullable=False)
    payment_status: Mapped[PaymentStatus] = mapped_column(
        Enum(PaymentStatus), default=PaymentStatus.PENDING, index=True
    )
    scf_account_code: Mapped[str] = mapped_column(String(32), default="700")
    shipped_batch_ids: Mapped[list] = mapped_column(JSON, default=list)
    notes: Mapped[Optional[str]] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    customer: Mapped["Customer"] = relationship(back_populates="invoices")


class JournalEntry(Base):
    """Double-entry Algerian SCF accounting subledger automatically reconciled from AP & AR."""
    __tablename__ = "journal_entries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    entry_ref: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    entry_date: Mapped[date] = mapped_column(Date, default=date.today, index=True)
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)  # AP_INVOICE | AR_INVOICE
    source_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    scf_account: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    description: Mapped[str] = mapped_column(String(255), nullable=False)
    debit_amount: Mapped[float] = mapped_column(Float, default=0.0)
    credit_amount: Mapped[float] = mapped_column(Float, default=0.0)
    reconciled: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


# ---------------------------------------------------------------------------
# Multi-Industry Extensible Schema Studio (Admin-Managed Custom Table Attributes)
# ---------------------------------------------------------------------------

class CustomFieldDefinition(Base):
    """
    Allows Admins to customize ERP table attributes dynamically for ANY industry
    (Food, Pharma, Cosmetics, Manufacturing, Electronics...) with per-field RBAC edit controls.
    """
    __tablename__ = "custom_field_definitions"
    __table_args__ = (UniqueConstraint("entity_type", "field_key", name="uq_entity_custom_field"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    entity_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)  # ITEM | SUPPLIER | STOCK_BATCH | PURCHASE_ORDER | CUSTOMER
    field_key: Mapped[str] = mapped_column(String(64), nullable=False)
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    field_type: Mapped[str] = mapped_column(String(24), default="TEXT")  # TEXT | NUMBER | BOOLEAN | DATE | SELECT
    options: Mapped[list] = mapped_column(JSON, default=list)  # Choices for SELECT
    unit: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    is_required: Mapped[bool] = mapped_column(Boolean, default=False)
    show_in_table: Mapped[bool] = mapped_column(Boolean, default=True)
    allowed_edit_roles: Mapped[list] = mapped_column(JSON, default=lambda: ["ADMIN"])
    display_order: Mapped[int] = mapped_column(Integer, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class QCWorkflowStage(Base):
    """
    Admin-configurable Quality Control & Production Workflow Stages for any industry.
    E.g. Pharma GMP: Incoming Raw -> Bulk Semi-Finished (IPC) -> Packaging QC -> Final QP Release.
    """
    __tablename__ = "qc_workflow_stages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    stage_code: Mapped[str] = mapped_column(String(48), unique=True, nullable=False, index=True)
    stage_name: Mapped[str] = mapped_column(String(120), nullable=False)
    stage_order: Mapped[int] = mapped_column(Integer, default=1)
    applies_to_category: Mapped[str] = mapped_column(String(32), default="RAW_MATERIAL")  # RAW_MATERIAL | SEMI_FINISHED | FINISHED_GOOD | PACKAGING | ANY
    auto_quarantine: Mapped[bool] = mapped_column(Boolean, default=True)
    requires_lab_test: Mapped[bool] = mapped_column(Boolean, default=True)
    allowed_signoff_roles: Mapped[list] = mapped_column(JSON, default=lambda: ["ADMIN", "QUALITY_LAB"])
    required_parameters: Mapped[list] = mapped_column(JSON, default=list)  # e.g. ["ph", "moisture", "purity"]
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
