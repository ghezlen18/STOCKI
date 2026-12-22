"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Camera, Plus, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import { Item, PurchaseOrder, Supplier } from "@/lib/types";
import { formatCurrency } from "@/lib/utils";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "@/components/ui/primitives";

export default function ProcurementPage() {
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [showCreate, setShowCreate] = useState(false);

  // New PO form state
  const [poNumber, setPoNumber] = useState(`PO-2026-0${Math.floor(10 + Math.random() * 89)}`);
  const [supplierId, setSupplierId] = useState<string>("");
  const [itemId, setItemId] = useState<string>("");
  const [qty, setQty] = useState("250");
  const [unitPrice, setUnitPrice] = useState("8.50");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const [p, s, i] = await Promise.all([api.listPOs(), api.listSuppliers(), api.listItems()]);
    setPos(p);
    setSuppliers(s);
    setItems(i);
    if (s[0] && !supplierId) setSupplierId(String(s[0].id));
    if (i[0] && !itemId) {
      setItemId(String(i[0].id));
      setUnitPrice(String(i[0].standard_unit_price));
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreatePO = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierId || !itemId) return;
    setSaving(true);
    try {
      await api.createPO({
        po_number: poNumber,
        supplier_id: Number(supplierId),
        currency: "EUR",
        notes,
        items: [
          {
            item_id: Number(itemId),
            ordered_quantity: parseFloat(qty) || 1,
            unit_price: parseFloat(unitPrice) || 1,
          },
        ],
      });
      setShowCreate(false);
      setPoNumber(`PO-2026-0${Math.floor(10 + Math.random() * 89)}`);
      setNotes("");
      await load();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Purchase Orders &amp; Quality Master Data
          </h1>
          <p className="text-sm text-slate-500">
            Manage supplier orders and inspect item-level quality specifications enforced by the OCR Rules Engine.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
            <Plus className="h-4 w-4" /> New Purchase Order
          </Button>
        </div>
      </div>

      {showCreate && (
        <Card className="border-blue-200">
          <CardHeader>
            <CardTitle>Issue New Purchase Order</CardTitle>
            <CardDescription>Creates an ISSUED PO immediately available on the Dock &amp; Lab scanner.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreatePO} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-600">PO Number</label>
                <Input value={poNumber} onChange={(e) => setPoNumber(e.target.value)} required />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Supplier</label>
                <select
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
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
                <label className="text-xs font-semibold text-slate-600">Material / Packaging Item</label>
                <select
                  value={itemId}
                  onChange={(e) => {
                    setItemId(e.target.value);
                    const it = items.find((x) => String(x.id) === e.target.value);
                    if (it) setUnitPrice(String(it.standard_unit_price));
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
              <div>
                <label className="text-xs font-semibold text-slate-600">Ordered Quantity</label>
                <Input type="number" step="0.01" value={qty} onChange={(e) => setQty(e.target.value)} required />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Unit Price (EUR)</label>
                <Input type="number" step="0.01" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} required />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Notes</label>
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional delivery note" />
              </div>
              <div className="sm:col-span-3 flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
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

      {/* PO Table */}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="text-left px-4 py-3">PO Number</th>
                <th className="text-left px-4 py-3">Supplier</th>
                <th className="text-left px-4 py-3">Items (Ordered / Received)</th>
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
                        {pi.ordered_quantity} {pi.item?.unit_of_measure}{" "}
                        <span className="text-slate-500">(Rec: {pi.received_quantity})</span>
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

      {/* Master Item Quality Specs Catalog */}
      <Card>
        <CardHeader>
          <CardTitle>Item Quality Specifications (Quality Gate Reference)</CardTitle>
          <CardDescription>
            Thresholds automatically enforced against extracted COA lab parameters.
          </CardDescription>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-y border-slate-200 uppercase text-slate-500">
              <tr>
                <th className="text-left px-4 py-2.5">SKU &amp; Item</th>
                <th className="text-left px-4 py-2.5">Category</th>
                <th className="text-left px-4 py-2.5">Brix Range</th>
                <th className="text-left px-4 py-2.5">pH Range</th>
                <th className="text-left px-4 py-2.5">Max Moisture</th>
                <th className="text-left px-4 py-2.5">Shelf Life</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((it) => (
                <tr key={it.id}>
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-slate-900">{it.name}</div>
                    <div className="font-mono text-slate-500">{it.sku}</div>
                  </td>
                  <td className="px-4 py-2.5"><Badge>{it.category}</Badge></td>
                  <td className="px-4 py-2.5 font-mono">
                    {it.min_brix != null ? `${it.min_brix} – ${it.max_brix}°Bx` : "—"}
                  </td>
                  <td className="px-4 py-2.5 font-mono">
                    {it.min_ph != null ? `${it.min_ph} – ${it.max_ph}` : "—"}
                  </td>
                  <td className="px-4 py-2.5 font-mono">
                    {it.max_moisture != null ? `≤ ${it.max_moisture}%` : "—"}
                  </td>
                  <td className="px-4 py-2.5 font-mono">{it.shelf_life_days} days</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
