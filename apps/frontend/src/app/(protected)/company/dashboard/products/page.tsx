"use client";

import { useState } from "react";
import { Plus, Search, Filter, Edit, Trash2, AlertTriangle, X } from "lucide-react";
import { ImageUpload } from "@/common/components/ui/image-upload";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/common/components/ui/card";
import { Button } from "@/common/components/ui/button";
import { WriteButton } from "@/common/components/write-button";
import { Input } from "@/common/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/common/components/ui/select";
import { DataTable, Column } from "@/common/components/ui/data-table";
import { Badge } from "@/common/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/common/components/ui/label";
import { toast } from "sonner";
import {
  useGetCompanyProducts,
  useCreateCompanyProduct,
  useUpdateCompanyProduct,
  useDeleteCompanyProduct,
  type CreateCompanyProductInput,
} from "@/fetchers/company/companyProductQueries";
import axiosInstance from "@/common/lib/axios";
import { BusinessDownloadDialog, fetchAllPages } from "@/components/downloads/BusinessDownloadDialog";
import { useIsViewOnly } from "@/common/store/store";

export default function CompanyProductsPage() {
  const isViewOnly = useIsViewOnly();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<any>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [productToDelete, setProductToDelete] = useState<{ id: string; name: string } | null>(null);

  // Form state
  const [formData, setFormData] = useState<CreateCompanyProductInput>({
    name: "",
    description: "",
    type: "FEED",
    unit: "kg",
    unitSellingPrice: 0,
    unitCostPrice: 0,
    quantity: 0,
    imageUrl: "",
  });
  const [unitConversions, setUnitConversions] = useState<Array<{ unitName: string; conversionFactor: number }>>([]);

  // Queries
  const { data: productsData, isLoading } = useGetCompanyProducts({
    page,
    limit: 10,
    search,
    type: typeFilter || undefined,
  });

  const createMutation = useCreateCompanyProduct();
  const updateMutation = useUpdateCompanyProduct();
  const deleteMutation = useDeleteCompanyProduct();

  const handleOpenDialog = (product?: any) => {
    if (product) {
      setEditingProduct(product);
      setFormData({
        name: product.name,
        description: product.description || "",
        type: product.type,
        unit: product.unit,
        unitSellingPrice: Number(product.unitSellingPrice),
        unitCostPrice: Number(product.unitCostPrice || 0),
        quantity: Number(product.quantity),
        imageUrl: product.imageUrl || "",
      });
      setUnitConversions(
        (product.unitConversions || []).map((uc: any) => ({
          unitName: uc.unitName,
          conversionFactor: Number(uc.conversionFactor),
        }))
      );
    } else {
      setEditingProduct(null);
      setFormData({
        name: "",
        description: "",
        type: "FEED",
        unit: "kg",
        unitSellingPrice: 0,
        unitCostPrice: 0,
        quantity: 0,
        imageUrl: "",
      });
      setUnitConversions([]);
    }
    setIsDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setIsDialogOpen(false);
    setEditingProduct(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isViewOnly) return;

    const payload = {
      ...formData,
      unitConversions: unitConversions.filter((uc) => uc.unitName && uc.conversionFactor > 0),
    };

    try {
      if (editingProduct) {
        await updateMutation.mutateAsync({
          id: editingProduct.id,
          ...payload,
        });
        toast.success("Product updated successfully");
      } else {
        await createMutation.mutateAsync(payload);
        toast.success("Product created successfully");
      }
      handleCloseDialog();
    } catch (error: any) {
      toast.error(error.response?.data?.message || "An error occurred");
    }
  };

  const handleOpenDeleteDialog = (id: string, name: string) => {
    setProductToDelete({ id, name });
    setIsDeleteDialogOpen(true);
  };

  const handleCloseDeleteDialog = () => {
    setIsDeleteDialogOpen(false);
    setProductToDelete(null);
  };

  const handleConfirmDelete = async () => {
    if (!productToDelete) return;
    if (isViewOnly) return;

    try {
      await deleteMutation.mutateAsync(productToDelete.id);
      toast.success("Product deleted successfully");
      handleCloseDeleteDialog();
    } catch (error: any) {
      toast.error(error.response?.data?.message || "Failed to delete product");
    }
  };

  const products = productsData?.data || [];
  const pagination = productsData?.pagination;
  const downloadInventory = async () => {
    const allProducts = await fetchAllPages(async (downloadPage, limit) => {
      const { data } = await axiosInstance.get("/company/products", { params: { page: downloadPage, limit } });
      return { rows: data.data || [], totalPages: data.pagination?.totalPages };
    });
    const rows = allProducts.filter((product: any) => Number(product.currentStock ?? product.quantity ?? 0) > 0);
    return {
      columns: [
        { label: "Product", value: (row: any) => row.name || "" },
        { label: "Type", value: (row: any) => row.type || "" },
        { label: "Stock", value: (row: any) => `${Number(row.currentStock ?? row.quantity ?? 0).toFixed(2)} ${row.unit || ""}` },
        { label: "Selling price", value: (row: any) => Number(row.unitSellingPrice || 0).toFixed(2) },
        { label: "Cost price", value: (row: any) => Number(row.unitCostPrice || 0).toFixed(2) },
      ],
      rows,
      summary: [{ label: "Products with stock", value: rows.length }],
    };
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Product Catalog</h1>
          <p className="text-sm md:text-base text-muted-foreground">
            Manage your products available for dealers
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <BusinessDownloadDialog title="inventory" fileName="company-inventory" getData={downloadInventory} hasDateFilter={false} buttonLabel="Download inventory" />
          <WriteButton onClick={() => handleOpenDialog()} className="bg-primary">
            <Plus className="mr-2 h-4 w-4" />
            <span className="hidden sm:inline">Add Product</span>
            <span className="sm:hidden">Add</span>
          </WriteButton>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="pt-4 pb-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search products..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-10"
                />
              </div>
            </div>
            <Select value={typeFilter || "ALL"} onValueChange={(value) => setTypeFilter(value === "ALL" ? "" : value)}>
              <SelectTrigger className="w-full sm:w-[150px]">
                <Filter className="mr-2 h-4 w-4" />
                <SelectValue placeholder="All Types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Types</SelectItem>
                <SelectItem value="FEED">Feed</SelectItem>
                <SelectItem value="OTHER">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Products Table */}
      <Card>
        <CardHeader className="p-3 md:p-6">
          <CardTitle className="text-base md:text-lg">Products</CardTitle>
          <CardDescription className="text-xs md:text-sm">
            {pagination?.total || 0} total products in catalog
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable
            data={products}
            loading={isLoading}
            emptyMessage="No products found. Add your first product to get started."
            columns={[
              {
                key: 'name',
                label: 'Name',
                width: '140px',
                render: (val) => <span className="font-medium">{val}</span>
              },
              {
                key: 'type',
                label: 'Type',
                width: '80px',
                render: (val) => (
                  <Badge variant="secondary" className="text-xs">{val}</Badge>
                )
              },
              {
                key: 'unit',
                label: 'Unit',
                width: '120px',
                render: (_val: any, row: any) => (
                  <div className="flex items-center gap-1 flex-wrap">
                    <span>{row.unit}</span>
                    {row.unitConversions?.map((uc: any) => (
                      <Badge key={uc.id} variant="outline" className="text-[10px] px-1 py-0">
                        {uc.unitName}
                      </Badge>
                    ))}
                  </div>
                ),
              },
              {
                key: 'unitCostPrice',
                label: 'Cost Price',
                align: 'right',
                width: '100px',
                render: (val) => `रू ${Number(val || 0).toFixed(2)}`
              },
              {
                key: 'unitSellingPrice',
                label: 'Selling Price',
                align: 'right',
                width: '100px',
                render: (val) => `रू ${Number(val).toFixed(2)}`
              },
              {
                key: 'currentStock',
                label: 'Qty',
                align: 'right',
                width: '80px',
                render: (val) => Number(val ?? 0).toFixed(2)
              },
              {
                key: 'totalPrice',
                label: 'Value',
                align: 'right',
                width: '100px',
                render: (_, row) =>
                  `रू ${(Number(row.currentStock ?? 0) * Number(row.unitSellingPrice ?? 0)).toFixed(2)}`
              },
              {
                key: 'actions',
                label: 'Actions',
                align: 'right',
                width: '110px',
                render: (_, row) => (
                  <div className="flex justify-end gap-1">
                    <WriteButton
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0"
                      onClick={() => handleOpenDialog(row)}
                      title="Edit"
                    >
                      <Edit className="h-3.5 w-3.5" />
                    </WriteButton>
                    <WriteButton
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0"
                      onClick={() => handleOpenDeleteDialog(row.id, row.name)}
                      title="Delete"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-red-600" />
                    </WriteButton>
                  </div>
                )
              }
            ] as Column[]}
          />

          {/* Pagination */}
          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between p-3 md:p-4 border-t">
              <span className="text-xs md:text-sm text-muted-foreground">
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => setPage(page - 1)}
                  disabled={page === 1}
                >
                  <span className="hidden sm:inline">Previous</span>
                  <span className="sm:hidden">Prev</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => setPage(page + 1)}
                  disabled={page === pagination.totalPages}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create/Edit Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <form onSubmit={handleSubmit} >
            <DialogHeader>
              <DialogTitle>
                {editingProduct ? "Edit Product" : "Add New Product"}
              </DialogTitle>
              <DialogDescription>
                {editingProduct
                  ? "Update product details in your catalog"
                  : "Add a new product to your catalog"}
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-4 py-4 ">
              <div className="space-y-2">
                <Label htmlFor="name">Product Name *</Label>
                <Input
                  id="name"
                  value={formData.name}
                  onChange={(e) =>
                    setFormData({ ...formData, name: e.target.value })
                  }
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="description">Description</Label>
                <Input
                  id="description"
                  value={formData.description}
                  onChange={(e) =>
                    setFormData({ ...formData, description: e.target.value })
                  }
                />
              </div>

              <div className="space-y-2">
                <Label>Product Image</Label>
                <ImageUpload
                  value={formData.imageUrl}
                  onChange={(url) =>
                    setFormData({ ...formData, imageUrl: url })
                  }
                  folder="products"
                  placeholder="Click or drag image to upload"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="type">Type *</Label>
                  <Select
                    value={formData.type}
                    onValueChange={(value) =>
                      setFormData({ ...formData, type: value })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="FEED">Feed</SelectItem>
                      <SelectItem value="OTHER">Other</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="unit">Base Unit *</Label>
                  <Input
                    id="unit"
                    value={formData.unit}
                    onChange={(e) =>
                      setFormData({ ...formData, unit: e.target.value })
                    }
                    placeholder="e.g., kg, pcs, liters"
                    required
                  />
                </div>
              </div>

              {/* Alternate Units */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Alternate Units (optional)</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setUnitConversions([...unitConversions, { unitName: "", conversionFactor: 0 }])}
                  >
                    <Plus className="mr-1 h-3 w-3" />
                    Add
                  </Button>
                </div>
                {unitConversions.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Define how many base units ({formData.unit || "units"}) equal 1 alternate unit.
                  </p>
                )}
                {unitConversions.map((uc, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <Input
                      value={uc.unitName}
                      onChange={(e) => {
                        const updated = [...unitConversions];
                        updated[idx] = { ...uc, unitName: e.target.value };
                        setUnitConversions(updated);
                      }}
                      placeholder="e.g. Sack"
                      className="flex-1"
                    />
                    <span className="text-xs text-muted-foreground whitespace-nowrap">= 1 × </span>
                    <Input
                      type="number"
                      step="0.01"
                      value={uc.conversionFactor || ""}
                      onChange={(e) => {
                        const updated = [...unitConversions];
                        updated[idx] = { ...uc, conversionFactor: parseFloat(e.target.value) || 0 };
                        setUnitConversions(updated);
                      }}
                      placeholder="50"
                      className="w-24"
                    />
                    <span className="text-xs text-muted-foreground">{formData.unit || "units"}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 w-8 p-0 text-red-500"
                      onClick={() => setUnitConversions(unitConversions.filter((_, i) => i !== idx))}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="unitCostPrice">Unit Cost Price</Label>
                  <Input
                    id="unitCostPrice"
                    type="number"
                    step="0.01"
                    value={formData.unitCostPrice}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        unitCostPrice: parseFloat(e.target.value) || 0,
                      })
                    }
                    placeholder="0.00"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="unitSellingPrice">Unit Selling Price *</Label>
                  <Input
                    id="unitSellingPrice"
                    type="number"
                    step="0.01"
                    value={formData.unitSellingPrice}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        unitSellingPrice: parseFloat(e.target.value) || 0,
                      })
                    }
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="quantity">Quantity *</Label>
                  <Input
                    id="quantity"
                    type="number"
                    step="0.01"
                    min={0}
                    value={formData.quantity}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        quantity: parseFloat(e.target.value) || 0,
                      })
                    }
                    required
                  />
                  <p className="text-xs text-muted-foreground">
                    Use 0 and add stock when you record production.
                  </p>
                </div>
              </div>

              {(formData.unitSellingPrice > 0 || formData.unitCostPrice > 0) && formData.quantity > 0 && (
                <div className="grid grid-cols-2 gap-4">
                  <div className="p-4 bg-muted rounded-lg">
                    <div className="text-sm font-medium">Total Cost Value</div>
                    <div className="text-2xl font-bold">
                      रू {(formData.unitCostPrice * formData.quantity).toFixed(2)}
                    </div>
                  </div>
                  <div className="p-4 bg-blue-50 text-blue-900 rounded-lg">
                    <div className="text-sm font-medium">Total Selling Value</div>
                    <div className="text-2xl font-bold">
                      रू {(formData.unitSellingPrice * formData.quantity).toFixed(2)}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={handleCloseDialog}
              >
                Cancel
              </Button>
              <WriteButton
                type="submit"
                disabled={createMutation.isPending || updateMutation.isPending}
              >
                {createMutation.isPending || updateMutation.isPending
                  ? "Saving..."
                  : editingProduct
                    ? "Update Product"
                    : "Add Product"}
              </WriteButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <AlertTriangle className="h-5 w-5" />
              Delete Product
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to delete{" "}
              <span className="font-semibold text-foreground">
                &ldquo;{productToDelete?.name}&rdquo;
              </span>
              ? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>

          <div className="bg-red-50 border border-red-200 rounded-lg p-4 my-4">
            <p className="text-sm text-red-800">
              Deleting this product will remove it from your catalog permanently.
              Any existing sales records will be preserved but the product will no longer be available.
            </p>
          </div>

          <DialogFooter className="gap-3 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={handleCloseDeleteDialog}
            >
              Cancel
            </Button>
            <WriteButton
              type="button"
              variant="destructive"
              className="bg-red-600 mx-2 hover:bg-red-700 text-white"
              onClick={handleConfirmDelete}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete"}
            </WriteButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
