"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Building2,
  Camera,
  Download,
  FlaskConical,
  Package,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  Warehouse as WarehouseIcon,
} from "lucide-react";
import { api } from "@/lib/api";
import { exportToCsv, printReport } from "@/lib/export";
import { Item, PurchaseOrder, Supplier, Warehouse, WarehouseType } from "@/lib/types";
import { formatCurrency } from "@/lib/utils";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "@/components/ui/primitives";

type TabKey = "pos" | "suppliers" | "items" | "warehouses";

export default function ProcurementPage() {
  const [tab, setTab] = useState<TabKey>("pos");
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // PO Creation state (supports multi-line items!)
  const [showCreatePO, setShowCreatePO] = useState(false);
  const [poNumber, setPoNumber] = useState(`PO-2026-0${Math.floor(10 + Math.random() * 89)}`);
  const [poSupplierId, setPoSupplierId] = useState("");
  const [poNotes, setPoNotes] = useState("");
  const [poLines, setPoLines] = useState<Array<{ item_id: string; ordered_quantity: string; unit_price: string }>>([
    { item_id: "", ordered_quantity: "250", unit_price: "8.50" },
  ]);

  // Supplier Creation state
  const [showCreateSup, setShowCreateSup] = useState(false);
  const [supCode, setSupCode] = useState("");
  const [supName, setSupName] = useState("");
  const [supEmail, setSupEmail] = useState("");
  const [supCountry, setSupCountry] = useState("");
  const [supTerms, setSupTerms] = useState("30");

  // Item Creation state
  const [showCreateItem, setShowCreateItem] = useState(false);
  const [itemSku, setItemSku] = useState("");
  const [itemName, setItemName] = useState("");
  const [itemCategory, setItemCategory] = useState("RAW_MATERIAL");
  const [itemUom, setItemUom] = useState("kg");
  const [itemPrice, setItemPrice] = useState("5.00");
  const [itemMinBrix, setItemMinBrix] = useState("");
  const [itemMaxBrix, setItemMaxBrix] = useState("");
  const [itemMinPh, setItemMinPh] = useState("");
  const [itemMaxPh, setItemMaxPh] = useState("");
  const [itemMaxMoisture, setItemMaxMoisture] = useState("");
  const [itemShelfLife, setItemShelfLife] = useState("180");
  const [itemMinStock, setItemMinStock] = useState("100");

  // Custom Quality Spec state
  const [specItemId, setSpecItemId] = useState<number | null>(null);
  const [specParam, setSpecParam] = useState("");
  const [specUnit, setSpecUnit] = useState("");
  const [specMin, setSpecMin] = useState("");
  const [specMax, setSpecMax] = useState("");

  // Warehouse Creation state
  const [showCreateWh, setShowCreateWh] = useState(false);
  const [whCode, setWhCode] = useState("");
  const [whName, setWhName] = useState("");
  const [whType, setWhType] = useState<WarehouseType>("BUFFER");
  const [whLocation, setWhLocation] = useState("");
  const [whCapacity, setWhCapacity] = useState("10000");

  const load = async () => {
    setError(null);
    const [p, s, i, w] = await Promise.all([
      api.listPOs(),
      api.listSuppliers(),
      api.listItems(),
      api.listMasterWarehouses(),
    ]);
    setPos(p);
    setSuppliers(s);
    setItems(i);
    setWarehouses(w);
    if (s[0] && !poSupplierId) setPoSupplierId(String(s[0].id));
    if (i[0] && !poLines[0]?.item_id) {
      setPoLines([{ item_id: String(i[0].id), ordered_quantity: "250", unit_price: String(i[0].standard_unit_price) }]);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreatePO = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!poSupplierId) return;
    setSaving(true);
    setError(null);
    try {
      await api.createPO({
        po_number: poNumber,
        supplier_id: Number(poSupplierId),
        currency: "EUR",
        notes: poNotes,
        items: poLines
          .filter((l) => l.item_id)
          .map((l) => ({
            item_id: Number(l.item_id),
            ordered_quantity: parseFloat(l.ordered_quantity) || 1,
            unit_price: parseFloat(l.unit_price) || 1,
          })),
      });
      setShowCreatePO(false);
      setPoNumber(`PO-2026-0${Math.floor(10 + Math.random() * 89)}`);
      setPoNotes("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create PO");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.createSupplier({
        code: supCode,
        name: supName,
        email: supEmail || undefined,
        country: supCountry || undefined,
        payment_terms_days: parseInt(supTerms, 10) || 30,
      });
      setShowCreateSup(false);
      setSupCode("");
      setSupName("");
      setSupEmail("");
      setSupCountry("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create supplier");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.createItem({
        sku: itemSku,
        name: itemName,
        category: itemCategory,
        unit_of_measure: itemUom,
        standard_unit_price: parseFloat(itemPrice) || 0,
        min_brix: itemMinBrix ? parseFloat(itemMinBrix) : null,
        max_brix: itemMaxBrix ? parseFloat(itemMaxBrix) : null,
        min_ph: itemMinPh ? parseFloat(itemMinPh) : null,
        max_ph: itemMaxPh ? parseFloat(itemMaxPh) : null,
        max_moisture: itemMaxMoisture ? parseFloat(itemMaxMoisture) : null,
        shelf_life_days: parseInt(itemShelfLife, 10) || 180,
        min_stock_level: parseFloat(itemMinStock) || 100,
        requires_coa: true,
      });
      setShowCreateItem(false);
      setItemSku("");
      setItemName("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create item");
    } finally {
      setSaving(false);
    }
  };

  const handleAddCustomSpec = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!specItemId || !specParam.trim()) return;
    setSaving(true);
    try {
      await api.addQualitySpec(specItemId, {
        parameter_name: specParam.trim().toLowerCase(),
        unit: specUnit.trim() || undefined,
        min_value: specMin ? parseFloat(specMin) : null,
        max_value: specMax ? parseFloat(specMax) : null,
      });
      setSpecItemId(null);
      setSpecParam("");
      setSpecUnit("");
      setSpecMin("");
      setSpecMax("");
      await load();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSpec = async (specId: number) => {
    await api.deleteQualitySpec(specId);
    await load();
  };

  const handleCreateWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.createWarehouse({
        code: whCode,
        name: whName,
        warehouse_type: whType,
        location: whLocation || undefined,
        capacity_units: whCapacity ? parseFloat(whCapacity) : undefined,
      });
      setShowCreateWh(false);
      setWhCode("");
      setWhName("");
      setWhLocation("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create warehouse");
    } finally {
      setSaving(false);
    }
  };

  const exportPOsCsv = () => {
    exportToCsv(
      "purchase_orders.csv",
      ["PO Number", "Supplier", "Order Date", "Currency", "Total Amount", "Status", "Lines"],
      pos.map((po) => [
        po.po_number,
        po.supplier?.name || "",
        po.order_date,
        po.currency,
        po.total_amount,
        po.status,
        po.items.map((i) => `${i.item?.sku}:${i.received_quantity}/${i.ordered_quantity}`).join(" | "),
      ])
    );
  };

  const printPOs = () => {
    printReport(
      "Purchase Orders Report",
      ["PO Number", "Supplier", "Date", "Items (Rec/Ord)", "Total", "Status"],
      pos.map((po) => [
        po.po_number,
        po.supplier?.name || "",
        po.order_date,
        po.items.map((i) => `${i.item?.sku} (${i.received_quantity}/${i.ordered_quantity})`).join(", "),
        formatCurrency(po.total_amount, po.currency),
        po.status,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Procurement &amp; Master Data Hub
          </h1>
          <p className="text-sm text-slate-500">
            Manage Purchase Orders, Suppliers, Industry-Agnostic Items &amp; Custom Quality Specs, and Warehouses.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          {tab === "pos" && (
            <>
              <Button variant="outline" size="sm" onClick={exportPOsCsv}>
                <Download className="h-3.5 w-3.5" /> CSV
              </Button>
              <Button variant="outline" size="sm" onClick={printPOs}>
                <Printer className="h-3.5 w-3.5" /> Print PDF
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Module Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <Button size="sm" variant={tab === "pos" ? "default" : "outline"} onClick={() => setTab("pos")}>
          Purchase Orders ({pos.length})
        </Button>
        <Button size="sm" variant={tab === "suppliers" ? "default" : "outline"} onClick={() => setTab("suppliers")}>
          <Building2 className="h-3.5 w-3.5" /> Suppliers ({suppliers.length})
        </Button>
        <Button size="sm" variant={tab === "items" ? "default" : "outline"} onClick={() => setTab("items")}>
          <Package className="h-3.5 w-3.5" /> Items &amp; Quality Specs ({items.length})
        </Button>
        <Button size="sm" variant={tab === "warehouses" ? "default" : "outline"} onClick={() => setTab("warehouses")}>
          <WarehouseIcon className="h-3.5 w-3.5" /> Warehouses ({warehouses.length})
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* TAB 1: PURCHASE ORDERS */}
      {tab === "pos" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setShowCreatePO((v) => !v)}>
              <Plus className="h-4 w-4" /> New Purchase Order
            </Button>
          </div>

          {showCreatePO && (
            <Card className="border-blue-200">
              <CardHeader>
                <CardTitle>Issue Multi-Line Purchase Order</CardTitle>
                <CardDescription>Supports multiple raw materials or packaging lines on a single PO.</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreatePO} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-slate-600">PO Number</label>
                      <Input value={poNumber} onChange={(e) => setPoNumber(e.target.value)} required />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-600">Supplier</label>
                      <select
                        value={poSupplierId}
                        onChange={(e) => setPoSupplierId(e.target.value)}
                        className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                      >
                        {suppliers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-600">Notes</label>
                      <Input value={poNotes} onChange={(e) => setPoNotes(e.target.value)} placeholder="Delivery instructions" />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase text-slate-500">Order Lines</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setPoLines((prev) => [
                            ...prev,
                            {
                              item_id: items[0] ? String(items[0].id) : "",
                              ordered_quantity: "100",
                              unit_price: items[0] ? String(items[0].standard_unit_price) : "10",
                            },
                          ])
                        }
                      >
                        <Plus className="h-3.5 w-3.5" /> Add Line
                      </Button>
                    </div>
                    {poLines.map((line, idx) => (
                      <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                        <div className="sm:col-span-6">
                          <label className="text-[11px] font-semibold text-slate-500">Item</label>
                          <select
                            value={line.item_id}
                            onChange={(e) => {
                              const val = e.target.value;
                              const it = items.find((x) => String(x.id) === val);
                              setPoLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx
                                    ? { ...l, item_id: val, unit_price: it ? String(it.standard_unit_price) : l.unit_price }
                                    : l
                                )
                              );
                            }}
                            className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                          >
                            {items.map((it) => (
                              <option key={it.id} value={it.id}>
                                {it.sku} — {it.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-3">
                          <label className="text-[11px] font-semibold text-slate-500">Qty</label>
                          <Input
                            type="number"
                            step="0.01"
                            value={line.ordered_quantity}
                            onChange={(e) =>
                              setPoLines((prev) =>
                                prev.map((l, i) => (i === idx ? { ...l, ordered_quantity: e.target.value } : l))
                              )
                            }
                            required
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-[11px] font-semibold text-slate-500">Unit Price</label>
                          <Input
                            type="number"
                            step="0.01"
                            value={line.unit_price}
                            onChange={(e) =>
                              setPoLines((prev) =>
                                prev.map((l, i) => (i === idx ? { ...l, unit_price: e.target.value } : l))
                              )
                            }
                            required
                          />
                        </div>
                        <div className="sm:col-span-1">
                          {poLines.length > 1 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => setPoLines((prev) => prev.filter((_, i) => i !== idx))}
                            >
                              <Trash2 className="h-4 w-4 text-rose-500" />
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" onClick={() => setShowCreatePO(false)}>
                      Cancel
                    </Button>
                    <Button type="submit" disabled={saving}>
                      {saving ? "Creating..." : "Create PO"}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="text-left px-4 py-3">PO Number</th>
                    <th className="text-left px-4 py-3">Supplier</th>
                    <th className="text-left px-4 py-3">Items (Received / Ordered)</th>
                    <th className="text-right px-4 py-3">Total</th>
                    <th className="text-left px-4 py-3">Status</th>
                    <th className="text-right px-4 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pos.map((po) => (
                    <tr key={po.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3.5 font-mono font-bold text-slate-900">{po.po_number}</td>
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-slate-900">{po.supplier?.name}</div>
                        <div className="text-xs text-slate-500">{po.order_date}</div>
                      </td>
                      <td className="px-4 py-3.5 text-xs space-y-1">
                        {po.items.map((pi) => (
                          <div key={pi.id}>
                            <span className="font-mono font-semibold">{pi.item?.sku}</span> —{" "}
                            <strong>{pi.received_quantity}</strong> / {pi.ordered_quantity}{" "}
                            {pi.item?.unit_of_measure}
                          </div>
                        ))}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-semibold">
                        {formatCurrency(po.total_amount, po.currency)}
                      </td>
                      <td className="px-4 py-3.5">
                        <Badge
                          variant={
                            po.status === "RECEIVED" || po.status === "CLOSED"
                              ? "success"
                              : po.status === "DISCREPANCY"
                              ? "danger"
                              : po.status === "PARTIALLY_RECEIVED"
                              ? "warning"
                              : "info"
                          }
                        >
                          {po.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <Link href="/dock-upload">
                          <Button size="sm" variant="outline">
                            <Camera className="h-3.5 w-3.5" /> Scan Doc
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 2: SUPPLIERS */}
      {tab === "suppliers" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setShowCreateSup((v) => !v)}>
              <Plus className="h-4 w-4" /> Add Supplier
            </Button>
          </div>

          {showCreateSup && (
            <Card className="border-blue-200">
              <CardHeader>
                <CardTitle>Register New Supplier</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateSupplier} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Supplier Code</label>
                    <Input value={supCode} onChange={(e) => setSupCode(e.target.value)} placeholder="SUP-004" required />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Company Name</label>
                    <Input value={supName} onChange={(e) => setSupName(e.target.value)} required />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Email</label>
                    <Input type="email" value={supEmail} onChange={(e) => setSupEmail(e.target.value)} />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Country</label>
                    <Input value={supCountry} onChange={(e) => setSupCountry(e.target.value)} placeholder="Morocco" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Payment Terms (Days)</label>
                    <Input type="number" value={supTerms} onChange={(e) => setSupTerms(e.target.value)} />
                  </div>
                  <div className="flex items-end gap-2">
                    <Button type="submit" disabled={saving}>Save Supplier</Button>
                    <Button type="button" variant="outline" onClick={() => setShowCreateSup(false)}>Cancel</Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="text-left px-4 py-3">Code</th>
                    <th className="text-left px-4 py-3">Name</th>
                    <th className="text-left px-4 py-3">Contact</th>
                    <th className="text-left px-4 py-3">Country</th>
                    <th className="text-right px-4 py-3">Payment Terms</th>
                    <th className="text-left px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {suppliers.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3 font-mono font-bold text-slate-900">{s.code}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{s.name}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">{s.email || "—"}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">{s.country || "—"}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs">{s.payment_terms_days} days</td>
                      <td className="px-4 py-3">
                        <Badge variant={s.is_active ? "success" : "neutral"}>
                          {s.is_active ? "ACTIVE" : "INACTIVE"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 3: ITEMS & CUSTOM INDUSTRY-AGNOSTIC QUALITY SPECS */}
      {tab === "items" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setShowCreateItem((v) => !v)}>
              <Plus className="h-4 w-4" /> Add Master Item
            </Button>
          </div>

          {showCreateItem && (
            <Card className="border-blue-200">
              <CardHeader>
                <CardTitle>Create Raw Material / Packaging Item</CardTitle>
                <CardDescription>Define standard pricing, reorder threshold, and built-in COA specs.</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateItem} className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-600">SKU</label>
                    <Input value={itemSku} onChange={(e) => setItemSku(e.target.value)} placeholder="RM-SUGAR-05" required />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-xs font-semibold text-slate-600">Item Name</label>
                    <Input value={itemName} onChange={(e) => setItemName(e.target.value)} required />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Category</label>
                    <select
                      value={itemCategory}
                      onChange={(e) => setItemCategory(e.target.value)}
                      className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="RAW_MATERIAL">RAW_MATERIAL</option>
                      <option value="PACKAGING">PACKAGING</option>
                      <option value="FINISHED_GOOD">FINISHED_GOOD</option>
                      <option value="CONSUMABLE">CONSUMABLE</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Unit (UoM)</label>
                    <Input value={itemUom} onChange={(e) => setItemUom(e.target.value)} required />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Std Unit Price (€)</label>
                    <Input type="number" step="0.01" value={itemPrice} onChange={(e) => setItemPrice(e.target.value)} />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Shelf Life (Days)</label>
                    <Input type="number" value={itemShelfLife} onChange={(e) => setItemShelfLife(e.target.value)} />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Min Stock Alert</label>
                    <Input type="number" value={itemMinStock} onChange={(e) => setItemMinStock(e.target.value)} />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Min / Max Brix</label>
                    <div className="flex gap-1">
                      <Input placeholder="Min" type="number" step="0.1" value={itemMinBrix} onChange={(e) => setItemMinBrix(e.target.value)} />
                      <Input placeholder="Max" type="number" step="0.1" value={itemMaxBrix} onChange={(e) => setItemMaxBrix(e.target.value)} />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Min / Max pH</label>
                    <div className="flex gap-1">
                      <Input placeholder="Min" type="number" step="0.1" value={itemMinPh} onChange={(e) => setItemMinPh(e.target.value)} />
                      <Input placeholder="Max" type="number" step="0.1" value={itemMaxPh} onChange={(e) => setItemMaxPh(e.target.value)} />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Max Moisture (%)</label>
                    <Input type="number" step="0.1" value={itemMaxMoisture} onChange={(e) => setItemMaxMoisture(e.target.value)} />
                  </div>
                  <div className="flex items-end gap-2">
                    <Button type="submit" disabled={saving}>Save Item</Button>
                    <Button type="button" variant="outline" onClick={() => setShowCreateItem(false)}>Cancel</Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          {/* Custom Quality Spec Modal Card */}
          {specItemId !== null && (
            <Card className="border-indigo-300 bg-indigo-50/40">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <FlaskConical className="h-4 w-4 text-indigo-600" />
                  Add Industry-Agnostic Quality Spec Parameter
                </CardTitle>
                <CardDescription>
                  Add any custom COA parameter (e.g., viscosity, purity, gsm, density, fat_content) enforced automatically by the Quality Gate.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleAddCustomSpec} className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                  <Input placeholder="Parameter (e.g. purity)" value={specParam} onChange={(e) => setSpecParam(e.target.value)} required />
                  <Input placeholder="Unit (%, cP, gsm)" value={specUnit} onChange={(e) => setSpecUnit(e.target.value)} />
                  <Input type="number" step="0.01" placeholder="Min Value" value={specMin} onChange={(e) => setSpecMin(e.target.value)} />
                  <Input type="number" step="0.01" placeholder="Max Value" value={specMax} onChange={(e) => setSpecMax(e.target.value)} />
                  <div className="flex gap-2">
                    <Button type="submit" size="sm" disabled={saving}>Add Spec</Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setSpecItemId(null)}>Cancel</Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                  <tr>
                    <th className="text-left px-4 py-3">SKU &amp; Item</th>
                    <th className="text-left px-4 py-3">Core COA Specs</th>
                    <th className="text-left px-4 py-3">Custom Quality Specs</th>
                    <th className="text-right px-4 py-3">Min Stock / Shelf Life</th>
                    <th className="text-right px-4 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 text-sm">{it.name}</div>
                        <div className="font-mono text-slate-500">
                          {it.sku} • {formatCurrency(it.standard_unit_price)}/{it.unit_of_measure}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono space-y-0.5 text-slate-700">
                        <div>Brix: {it.min_brix != null ? `${it.min_brix}–${it.max_brix}°Bx` : "—"}</div>
                        <div>pH: {it.min_ph != null ? `${it.min_ph}–${it.max_ph}` : "—"}</div>
                        <div>Moisture: {it.max_moisture != null ? `≤ ${it.max_moisture}%` : "—"}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {it.quality_specs.map((sp) => (
                            <span
                              key={sp.id}
                              className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[11px] font-mono text-indigo-800"
                            >
                              {sp.parameter_name}: {sp.min_value ?? "—"}..{sp.max_value ?? "—"} {sp.unit || ""}
                              <button
                                type="button"
                                onClick={() => handleDeleteSpec(sp.id)}
                                className="text-indigo-400 hover:text-rose-600 ml-0.5"
                                title="Remove spec"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                          {it.quality_specs.length === 0 && <span className="text-slate-400">None</span>}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
                        <div>Min: {it.min_stock_level} {it.unit_of_measure}</div>
                        <div className="text-slate-500">{it.shelf_life_days}d shelf life</div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button size="sm" variant="outline" onClick={() => setSpecItemId(it.id)}>
                          <FlaskConical className="h-3 w-3" /> + Spec
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 4: WAREHOUSES */}
      {tab === "warehouses" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setShowCreateWh((v) => !v)}>
              <Plus className="h-4 w-4" /> Add Warehouse
            </Button>
          </div>

          {showCreateWh && (
            <Card className="border-blue-200">
              <CardHeader>
                <CardTitle>Create Storage Zone / Warehouse</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateWarehouse} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Warehouse Code</label>
                    <Input value={whCode} onChange={(e) => setWhCode(e.target.value)} placeholder="WH-BUF-02" required />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Name</label>
                    <Input value={whName} onChange={(e) => setWhName(e.target.value)} required />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Type</label>
                    <select
                      value={whType}
                      onChange={(e) => setWhType(e.target.value as WarehouseType)}
                      className="flex h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="MAIN">MAIN</option>
                      <option value="BUFFER">BUFFER</option>
                      <option value="BLOCKING_ZONE">BLOCKING_ZONE</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Location</label>
                    <Input value={whLocation} onChange={(e) => setWhLocation(e.target.value)} placeholder="Dock South" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Capacity Units</label>
                    <Input type="number" value={whCapacity} onChange={(e) => setWhCapacity(e.target.value)} />
                  </div>
                  <div className="flex items-end gap-2">
                    <Button type="submit" disabled={saving}>Save Warehouse</Button>
                    <Button type="button" variant="outline" onClick={() => setShowCreateWh(false)}>Cancel</Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {warehouses.map((w) => (
              <Card key={w.id}>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-slate-500">{w.code}</span>
                    <Badge
                      variant={
                        w.warehouse_type === "BLOCKING_ZONE"
                          ? "danger"
                          : w.warehouse_type === "BUFFER"
                          ? "warning"
                          : "info"
                      }
                    >
                      {w.warehouse_type}
                    </Badge>
                  </div>
                  <CardTitle className="mt-1">{w.name}</CardTitle>
                  <CardDescription>{w.location || "No location specified"}</CardDescription>
                </CardHeader>
                <CardContent className="text-xs text-slate-600">
                  Capacity: <strong>{w.capacity_units ? w.capacity_units.toLocaleString() : "Unlimited"}</strong> units
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
