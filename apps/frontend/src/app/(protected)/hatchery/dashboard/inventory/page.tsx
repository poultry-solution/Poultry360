"use client";

import { useEffect, useState } from "react";
import {
  Card,
  CardContent,
} from "@/common/components/ui/card";
import { Button } from "@/common/components/ui/button";
import { WriteButton } from "@/common/components/write-button";
import { Input } from "@/common/components/ui/input";
import { useIsViewOnly } from "@/common/store/store";
import { Label } from "@/common/components/ui/label";
import { Badge } from "@/common/components/ui/badge";
import { Modal, ModalContent, ModalFooter } from "@/common/components/ui/modal";
import { DateInput } from "@/common/components/ui/date-input";
import { DataTable, type Column } from "@/common/components/ui/data-table";
import { toast } from "sonner";
import {
  Package,
  Plus,
  Trash2,
  AlertTriangle,
  RefreshCw,
  Loader2,
} from "lucide-react";
import { apiErrorText, formatRatePerUnit } from "@/common/lib/utils";
import { getNepalTodayAd } from "@/common/lib/nepali-date";
import {
  useGetHatcheryInventoryTable,
  useGetHatcheryInventoryStatistics,
  useGetHatcheryLowStock,
  useUpdateHatcheryInventoryItem,
  useDeleteHatcheryInventoryItem,
  useReorderHatcheryInventoryItem,
  type HatcheryInventoryItemType,
  type HatcheryInventoryItem,
} from "@/fetchers/hatchery/hatcheryInventoryQueries";
import {
  useArchiveHatcheryProduct,
  useCreateHatcheryProduct,
  useGetHatcheryProducts,
  useUpdateHatcheryProduct,
  type HatcheryManufacturedProduct,
} from "@/fetchers/hatchery/hatcheryProductQueries";
import {
  ACCOUNT_FEATURE_KEYS,
  useAccountFeature,
} from "@/fetchers/accountFeatureQueries";
import axiosInstance from "@/common/lib/axios";
import { BusinessDownloadDialog } from "@/components/downloads/BusinessDownloadDialog";

// ==================== HELPERS ====================

const TABS: { type: HatcheryInventoryItemType | "ALL"; label: string }[] = [
  { type: "ALL", label: "All" },
  { type: "FEED", label: "Feed" },
  { type: "MEDICINE", label: "Medicine" },
  { type: "CHICKS", label: "Chicks" },
  { type: "RAW_MATERIAL", label: "Raw Material" },
  { type: "SELF_MADE", label: "Self Feed" },
  { type: "OTHER", label: "Other" },
];

const TYPE_COLORS: Record<HatcheryInventoryItemType, string> = {
  FEED: "bg-amber-100 text-amber-800",
  MEDICINE: "bg-blue-100 text-blue-800",
  CHICKS: "bg-yellow-100 text-yellow-800",
  RAW_MATERIAL: "bg-teal-100 text-teal-800",
  SELF_MADE: "bg-emerald-100 text-emerald-800",
  OTHER: "bg-purple-100 text-purple-800",
};

// Local on purpose: shared UI components are used by farmer/dealer/company
// pages too, so hatchery-only affordances stay in hatchery files.
function SexTag({ sex }: { sex?: "MALE" | "FEMALE" | "NA" }) {
  if (sex !== "MALE" && sex !== "FEMALE") return null;
  const isFemale = sex === "FEMALE";
  return (
    <span
      className={
        "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide " +
        (isFemale ? "bg-pink-100 text-pink-700" : "bg-sky-100 text-sky-700")
      }
    >
      {isFemale ? "Female" : "Male"}
    </span>
  );
}

const fmtStock = (n: number | string) =>
  Number(n || 0).toLocaleString("en-NP", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

// ==================== PAGE ====================

export default function HatcheryInventoryPage() {
  const isViewOnly = useIsViewOnly();
  const [activeTab, setActiveTab] = useState<HatcheryInventoryItemType | "ALL">(
    "ALL"
  );
  const [selectedItem, setSelectedItem] =
    useState<HatcheryInventoryItem | null>(null);

  // Modals
  const [isReorderOpen, setIsReorderOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isProductOpen, setIsProductOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<HatcheryManufacturedProduct | null>(null);

  // Forms
  const [reorderForm, setReorderForm] = useState({ quantity: "", date: "" });
  const [editForm, setEditForm] = useState({ name: "", unit: "", minStock: "" });
  const [productForm, setProductForm] = useState({ name: "", unit: "kg", minStock: "" });
  const { isEnabled: isSelfFeedEnabled } = useAccountFeature(
    ACCOUNT_FEATURE_KEYS.SELF_FEED_PRODUCTION
  );

  // Queries
  const { data: tableRes, isLoading } = useGetHatcheryInventoryTable(
    activeTab !== "ALL" ? activeTab : undefined
  );
  const { data: statsRes } = useGetHatcheryInventoryStatistics();
  const { data: lowStockRes } = useGetHatcheryLowStock();
  const { data: productsRes, isLoading: productsLoading } =
    useGetHatcheryProducts(
      { limit: 100 },
      { enabled: isSelfFeedEnabled }
    );

  useEffect(() => {
    if (!isSelfFeedEnabled) {
      if (activeTab === "RAW_MATERIAL" || activeTab === "SELF_MADE") {
        setActiveTab("ALL");
      }
      setIsProductOpen(false);
      setEditingProduct(null);
      setProductForm({ name: "", unit: "kg", minStock: "" });
    }
  }, [activeTab, isSelfFeedEnabled]);

  // Mutations
  const updateItem = useUpdateHatcheryInventoryItem();
  const deleteItem = useDeleteHatcheryInventoryItem();
  const reorderItem = useReorderHatcheryInventoryItem();
  const createProduct = useCreateHatcheryProduct();
  const updateProduct = useUpdateHatcheryProduct();
  const archiveProduct = useArchiveHatcheryProduct();

  const items: HatcheryInventoryItem[] = (tableRes?.data || []).filter(
    (item: HatcheryInventoryItem) =>
      isSelfFeedEnabled || item.itemType !== "RAW_MATERIAL"
  );
  const stats = statsRes?.data || {};
  const lowStockItems: HatcheryInventoryItem[] = (lowStockRes?.data || []).filter(
    (item: HatcheryInventoryItem) =>
      isSelfFeedEnabled || item.itemType !== "RAW_MATERIAL"
  );
  const manufacturedProducts: HatcheryManufacturedProduct[] = productsRes?.data || [];
  const visibleTotalItems = Math.max(
    0,
    Number(stats.totalItems ?? 0) -
      (isSelfFeedEnabled ? 0 : Number(stats.rawMaterialCount ?? 0))
  );
  const visibleLowStockCount = lowStockItems.length;
  const downloadInventory = async () => {
    const { data } = await axiosInstance.get("/hatchery/inventory/table");
    const rows = (data.data || []).filter((item: HatcheryInventoryItem) => Number(item.currentStock || 0) > 0 && (isSelfFeedEnabled || item.itemType !== "RAW_MATERIAL"));
    return {
      columns: [
        { label: "Item", value: (row: HatcheryInventoryItem) => row.name },
        { label: "Type", value: (row: HatcheryInventoryItem) => row.itemType },
        { label: "Stock", value: (row: HatcheryInventoryItem) => `${fmtStock(row.currentStock)} ${row.unit}` },
        { label: "Min stock", value: (row: HatcheryInventoryItem) => Number(row.minStock || 0).toFixed(2) },
        { label: "Cost per unit", value: (row: HatcheryInventoryItem) => Number(row.effectiveUnitCost ?? row.unitPrice ?? 0).toFixed(2) },
        { label: "Supplier", value: (row: HatcheryInventoryItem) => row.supplier?.name || "" },
      ],
      rows,
      summary: [{ label: "Items with stock", value: rows.length }],
    };
  };

  const openReorder = (item: HatcheryInventoryItem) => {
    setSelectedItem(item);
    setReorderForm({ quantity: "", date: getNepalTodayAd() });
    setIsReorderOpen(true);
  };

  const openEdit = (item: HatcheryInventoryItem) => {
    setSelectedItem(item);
    setEditForm({
      name: item.name,
      unit: item.unit,
      minStock: item.minStock !== null ? String(item.minStock) : "",
    });
    setIsEditOpen(true);
  };

  const openDelete = (item: HatcheryInventoryItem) => {
    setSelectedItem(item);
    setIsDeleteOpen(true);
  };

  // ==================== HANDLERS ====================

  const handleReorder = async () => {
    if (isViewOnly) return;
    if (!reorderForm.quantity || Number(reorderForm.quantity) <= 0) {
      toast.error("Quantity must be > 0");
      return;
    }
    if (!selectedItem) return;
    try {
      await reorderItem.mutateAsync({
        id: selectedItem.id,
        quantity: Number(reorderForm.quantity),
        date: reorderForm.date,
        note: `Reorder for ${selectedItem.name}`,
      });
      toast.success("Reorder purchase created and inventory updated");
      setIsReorderOpen(false);
    } catch (err: any) {
      toast.error(apiErrorText(err, "Failed to reorder"));
    }
  };

  const handleEdit = async () => {
    if (isViewOnly) return;
    if (!selectedItem || !editForm.name.trim()) {
      toast.error("Name is required");
      return;
    }
    try {
      await updateItem.mutateAsync({
        id: selectedItem.id,
        data: {
          name: editForm.name.trim(),
          unit: editForm.unit || undefined,
          minStock:
            editForm.minStock !== ""
              ? Number(editForm.minStock)
              : null,
        },
      });
      toast.success("Item updated");
      setIsEditOpen(false);
    } catch (err: any) {
      toast.error(apiErrorText(err, "Failed to update item"));
    }
  };

  const handleDelete = async () => {
    if (!selectedItem) return;
    if (isViewOnly) return;
    try {
      await deleteItem.mutateAsync(selectedItem.id);
      toast.success("Item removed");
      setIsDeleteOpen(false);
    } catch (err: any) {
      toast.error(apiErrorText(err, "Failed to delete item"));
    }
  };

  const handleCreateProduct = async () => {
    if (isViewOnly) return;
    if (!productForm.name.trim() || !productForm.unit.trim()) {
      toast.error("Product name and unit are required");
      return;
    }
    try {
      const input = {
        name: productForm.name.trim(),
        unit: productForm.unit.trim(),
        minStock: productForm.minStock ? Number(productForm.minStock) : null,
      };
      if (editingProduct) await updateProduct.mutateAsync({ id: editingProduct.id, input });
      else await createProduct.mutateAsync({ ...input, minStock: input.minStock ?? undefined });
      toast.success(editingProduct ? "Self Feed product updated" : "Self Feed product created");
      setProductForm({ name: "", unit: "kg", minStock: "" });
      setEditingProduct(null);
      setIsProductOpen(false);
    } catch (err: any) {
      toast.error(apiErrorText(err, "Failed to create product"));
    }
  };

  // ==================== RENDER ====================

  const canReorder = (item: HatcheryInventoryItem) =>
    item.supplierKey &&
    item.supplierKey !== "NONE" &&
    item.supplierKey.startsWith("HATCHERY_SUPPLIER:");

  const columns: Column<HatcheryInventoryItem>[] = [
    {
      key: "name",
      label: "Item",
      width: "220px",
      render: (_value, row) => {
        const isLow =
          row.minStock !== null &&
          Number(row.currentStock) < Number(row.minStock);
        return (
          <div className="flex items-center gap-1.5">
            {isLow && (
              <AlertTriangle className="w-3.5 h-3.5 text-red-500 shrink-0" />
            )}
            <span className="font-medium">{row.name}</span>
            <SexTag sex={row.sex} />
          </div>
        );
      },
    },
    {
      key: "itemType",
      label: "Type",
      width: "140px",
      render: (value) => (
        <Badge className={`text-xs ${TYPE_COLORS[value as HatcheryInventoryItemType]}`}>
          {String(value)}
        </Badge>
      ),
    },
    {
      key: "currentStock",
      label: "Stock",
      align: "right",
      width: "160px",
      render: (value, row) => (
        <span className="font-semibold">
          {fmtStock(value)}{" "}
          <span className="text-muted-foreground font-normal">{row.unit}</span>
        </span>
      ),
    },
    {
      key: "unitPrice",
      label: "Cost / Unit",
      align: "right",
      width: "140px",
      render: (_value, row) => (
        <span className="text-muted-foreground">
          {formatRatePerUnit(
            row.effectiveUnitCost ?? row.unitPrice ?? 0,
            row.unit
          )}
        </span>
      ),
    },
    {
      key: "minStock",
      label: "Min Stock",
      align: "right",
      width: "160px",
      render: (value, row) =>
        value !== null && value !== undefined ? (
          <span className="text-muted-foreground">
            {fmtStock(value)} {row.unit}
          </span>
        ) : (
          "—"
        ),
    },
    {
      key: "__actions",
      label: "Actions",
      align: "right",
      width: "260px",
      render: (_value, row) => (
        <div className="flex items-center justify-end gap-1">
          {canReorder(row) && (
            <WriteButton
              variant="ghost"
              size="sm"
              className="h-7 text-xs text-orange-600 hover:text-orange-700"
              onClick={() => openReorder(row)}
            >
              <RefreshCw className="w-3 h-3 mr-1" />
              Reorder
            </WriteButton>
          )}
          <WriteButton
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            onClick={() => openEdit(row)}
          >
            Edit
          </WriteButton>
          {Number(row.currentStock) === 0 && (
            <WriteButton
              variant="ghost"
              size="sm"
              className="h-7 text-xs text-red-500 hover:text-red-600"
              onClick={() => openDelete(row)}
            >
              <Trash2 className="w-3 h-3" />
            </WriteButton>
          )}
        </div>
      ),
    },
  ];

  const productColumns: Column<HatcheryManufacturedProduct>[] = [
    { key: "name", label: "Product", render: (_, row) => <span className="font-medium">{row.name}</span> },
    { key: "currentStock", label: "Stock", align: "right", render: (value, row) => <span className="font-semibold">{fmtStock(value)} <span className="font-normal text-muted-foreground">{row.unit}</span></span> },
    { key: "unitCost", label: "Cost / Unit", align: "right", render: (value, row) => value == null ? "—" : <span className="text-muted-foreground">{formatRatePerUnit(value, row.unit)}</span> },
    { key: "lotCount", label: "Production Lots", align: "right" },
    { key: "minStock", label: "Min Stock", align: "right", render: (value, row) => value == null ? "—" : `${fmtStock(value)} ${row.unit}` },
    { key: "__actions", label: "", align: "right", render: (_, row) => <div className="flex justify-end gap-1">
      <WriteButton variant="ghost" size="sm" onClick={() => {
        setEditingProduct(row);
        setProductForm({ name: row.name, unit: row.unit, minStock: row.minStock == null ? "" : String(row.minStock) });
        setIsProductOpen(true);
      }}>Edit</WriteButton>
      {Number(row.currentStock) === 0 && <WriteButton variant="ghost" size="sm" className="text-red-500" onClick={async () => {
        if (isViewOnly) return;
        try { await archiveProduct.mutateAsync(row.id); toast.success("Product archived"); }
        catch (err: any) { toast.error(apiErrorText(err, "Failed to archive product")); }
      }}><Trash2 className="h-3.5 w-3.5 mr-1" /> Archive</WriteButton>}
    </div> },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Package className="w-6 h-6 text-orange-500" />
          <div>
          <h1 className="text-2xl font-bold">Inventory</h1>
          <p className="text-sm text-muted-foreground">
            {isSelfFeedEnabled
              ? "Purchased stock, raw materials, and Self Feed products"
              : "Purchased inventory and current stock"}
          </p>
          </div>
        </div>
        <div className="flex gap-2">
          <BusinessDownloadDialog title="inventory" fileName="hatchery-inventory" getData={downloadInventory} hasDateFilter={false} buttonLabel="Download inventory" />
          {activeTab === "SELF_MADE" && <WriteButton onClick={() => { setEditingProduct(null); setProductForm({ name: "", unit: "kg", minStock: "" }); setIsProductOpen(true); }}><Plus className="h-4 w-4 mr-1" /> Add Product</WriteButton>}
        </div>
      </div>

      {/* Stats */}
      {/* Small tiles, same size as Home; all in one row on a computer. */}
      <div className={`grid grid-cols-2 gap-3 sm:grid-cols-4 ${isSelfFeedEnabled ? "lg:grid-cols-7" : "lg:grid-cols-5"}`}>
        {[
          { label: "Total items", value: visibleTotalItems, sub: "All types" },
          { label: "Feed", value: stats.feedCount ?? 0, color: "text-amber-600", sub: "Items" },
          { label: "Medicine", value: stats.medicineCount ?? 0, color: "text-blue-600", sub: "Items" },
          { label: "Chicks", value: stats.chicksCount ?? 0, color: "text-yellow-600", sub: "Items" },
          ...(isSelfFeedEnabled
            ? [
                { label: "Raw material", value: stats.rawMaterialCount ?? 0, color: "text-teal-600", sub: "Items" },
                { label: "Self feed", value: manufacturedProducts.length, color: "text-emerald-600", sub: "Products" },
              ]
            : []),
          {
            label: "Low stock",
            value: visibleLowStockCount,
            color: visibleLowStockCount > 0 ? "text-red-600" : "text-gray-500",
            sub: "Below minimum",
          },
        ].map((s) => (
          <div key={s.label} className="rounded-lg border border-gray-200 bg-white px-3 py-2.5">
            <p className="truncate text-xs font-medium text-gray-600">{s.label}</p>
            <p className={`mt-0.5 text-lg font-bold md:text-xl ${s.color ?? ""}`}>{s.value}</p>
            <p className="truncate text-[11px] text-gray-500">{s.sub}</p>
          </div>
        ))}
      </div>

      {/* Low stock alert */}
      {lowStockItems.length > 0 && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-4 pb-3">
            <div className="flex items-center gap-2 mb-2">
              <AlertTriangle className="w-4 h-4 text-red-500" />
              <span className="text-sm font-semibold text-red-700">
                Low Stock Alert ({lowStockItems.length} item
                {lowStockItems.length !== 1 ? "s" : ""})
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {lowStockItems.map((item) => (
                <Badge
                  key={item.id}
                  variant="outline"
                  className="border-red-300 text-red-700"
                >
                  {item.name}
                  {item.sex === "MALE" || item.sex === "FEMALE"
                    ? ` (${item.sex === "FEMALE" ? "female" : "male"})`
                    : ""}
                  : {fmtStock(item.currentStock)} {item.unit}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tabs */}
      <div className="flex border-b gap-1">
        {TABS.filter(
          (tab) =>
            isSelfFeedEnabled ||
            (tab.type !== "RAW_MATERIAL" && tab.type !== "SELF_MADE")
        ).map((tab) => (
          <button
            key={tab.type}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab.type
                ? "border-orange-500 text-orange-600"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => setActiveTab(tab.type)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Inventory table */}
      {activeTab === "SELF_MADE" ? (
        productsLoading ? <div className="flex items-center justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div> : manufacturedProducts.length === 0 ? (
          <div className="text-center text-muted-foreground py-8">
            <Package className="w-12 h-12 mx-auto mb-3 text-muted-foreground/30" />
            <p className="font-medium">No Self Feed products</p>
            <p className="text-sm mt-1">Create a product here before recording production.</p>
          </div>
        ) : <DataTable data={manufacturedProducts} columns={productColumns} emptyMessage="No Self Feed products" />
      ) : isLoading ? (
        <div className="flex items-center justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : items.length === 0 ? (
        <div className="text-center text-muted-foreground py-8">
          <Package className="w-12 h-12 mx-auto mb-3 text-muted-foreground/30" />
          <p className="font-medium">No inventory items</p>
          <p className="text-sm mt-1">
            Items are automatically added when you record purchases from
            suppliers.
          </p>
        </div>
      ) : (
        <DataTable
          data={items}
          columns={columns}
          emptyMessage="No inventory items"
          rowClassName={(row) => {
            const isLow =
              row.minStock !== null &&
              Number(row.currentStock) < Number(row.minStock);
            return isLow ? "bg-red-50/50" : "";
          }}
        />
      )}

      {/* ==================== MODALS ==================== */}

      <Modal isOpen={isProductOpen} onClose={() => { setIsProductOpen(false); setEditingProduct(null); }} title={editingProduct ? "Edit Self Feed Product" : "Add Self Feed Product"}>
        <ModalContent>
          <div className="space-y-4">
            <div><Label>Product Name</Label><Input value={productForm.name} onChange={(e) => setProductForm((p) => ({ ...p, name: e.target.value }))} placeholder="e.g. Starter feed" /></div>
            <div><Label>Unit</Label><Input value={productForm.unit} onChange={(e) => setProductForm((p) => ({ ...p, unit: e.target.value }))} placeholder="kg" /></div>
            <div><Label>Minimum Stock (optional)</Label><Input type="number" min="0" value={productForm.minStock} onChange={(e) => setProductForm((p) => ({ ...p, minStock: e.target.value }))} /></div>
          </div>
        </ModalContent>
        <ModalFooter>
          <Button variant="outline" onClick={() => { setIsProductOpen(false); setEditingProduct(null); }}>Cancel</Button>
          <WriteButton onClick={handleCreateProduct} disabled={createProduct.isPending || updateProduct.isPending}>{createProduct.isPending || updateProduct.isPending ? "Saving..." : editingProduct ? "Save Changes" : "Create Product"}</WriteButton>
        </ModalFooter>
      </Modal>

      {/* Reorder */}
      <Modal
        isOpen={isReorderOpen}
        onClose={() => setIsReorderOpen(false)}
        title={`Reorder: ${selectedItem?.name}`}
      >
        <ModalContent>
          <p className="text-sm text-muted-foreground mb-4">
            This will create a new purchase transaction from the linked supplier
            and update inventory stock automatically.
          </p>
          <div className="space-y-4">
            <div>
              <Label>
                Quantity ({selectedItem?.unit})
              </Label>
              <Input
                type="number"
                min="0"
                placeholder="0"
                value={reorderForm.quantity}
                onChange={(e) =>
                  setReorderForm((p) => ({ ...p, quantity: e.target.value }))
                }
              />
            </div>
            <div>
              <Label>Date</Label>
              <DateInput
                value={reorderForm.date}
                onChange={(v) => setReorderForm((p) => ({ ...p, date: v }))}
              />
            </div>
          </div>
        </ModalContent>
        <ModalFooter>
          <Button variant="outline" onClick={() => setIsReorderOpen(false)}>
            Cancel
          </Button>
          <WriteButton
            className="bg-orange-500 hover:bg-orange-600"
            onClick={handleReorder}
            disabled={reorderItem.isPending}
          >
            {reorderItem.isPending ? "Creating..." : "Create Reorder"}
          </WriteButton>
        </ModalFooter>
      </Modal>

      {/* Edit Item */}
      <Modal
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        title={`Edit: ${selectedItem?.name}`}
      >
        <ModalContent>
          <div className="space-y-4">
            <div>
              <Label>Item Name</Label>
              <Input
                value={editForm.name}
                onChange={(e) =>
                  setEditForm((p) => ({ ...p, name: e.target.value }))
                }
              />
            </div>
            <div>
              <Label>Unit</Label>
              <Input
                value={editForm.unit}
                onChange={(e) =>
                  setEditForm((p) => ({ ...p, unit: e.target.value }))
                }
              />
            </div>
            <div>
              <Label>Minimum Stock (alert threshold)</Label>
              <Input
                type="number"
                min="0"
                placeholder="Leave blank for no alert"
                value={editForm.minStock}
                onChange={(e) =>
                  setEditForm((p) => ({ ...p, minStock: e.target.value }))
                }
              />
            </div>
          </div>
        </ModalContent>
        <ModalFooter>
          <Button variant="outline" onClick={() => setIsEditOpen(false)}>
            Cancel
          </Button>
          <WriteButton
            className="bg-orange-500 hover:bg-orange-600"
            onClick={handleEdit}
            disabled={updateItem.isPending}
          >
            {updateItem.isPending ? "Saving..." : "Save Changes"}
          </WriteButton>
        </ModalFooter>
      </Modal>

      {/* Delete Item */}
      <Modal
        isOpen={isDeleteOpen}
        onClose={() => setIsDeleteOpen(false)}
        title="Remove Item"
      >
        <ModalContent>
          <p className="text-sm text-muted-foreground">
            Remove <strong>{selectedItem?.name}</strong> from inventory? This
            is only allowed when stock is 0.
          </p>
        </ModalContent>
        <ModalFooter>
          <Button variant="outline" onClick={() => setIsDeleteOpen(false)}>
            Cancel
          </Button>
          <WriteButton
            variant="destructive"
            onClick={handleDelete}
            disabled={deleteItem.isPending}
          >
            {deleteItem.isPending ? "Removing..." : "Remove"}
          </WriteButton>
        </ModalFooter>
      </Modal>
    </div>
  );
}
