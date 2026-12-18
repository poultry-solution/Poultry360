"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Eye, Trash2 } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/common/components/ui/card";
import { Button } from "@/common/components/ui/button";
import { WriteButton } from "@/common/components/write-button";
import { DataTable, Column } from "@/common/components/ui/data-table";
import { Badge } from "@/common/components/ui/badge";
import {
  useGetCompanySales,
  type CompanySale,
} from "@/fetchers/company/companySaleQueries";
import { DateDisplay } from "@/common/components/ui/date-display";
import axiosInstance from "@/common/lib/axios";
import { BusinessDownloadDialog, fetchAllPages } from "@/components/downloads/BusinessDownloadDialog";
import { toNepalDayAd } from "@/common/lib/nepali-date";
import { DeleteCompanySaleDialog } from "@/components/company/DeleteCompanySaleDialog";
import { useIsViewOnly } from "@/common/store/store";

export default function CompanySalesPage() {
  const router = useRouter();
  const isViewOnly = useIsViewOnly();
  const [page, setPage] = useState(1);
  const [deleteSaleId, setDeleteSaleId] = useState<string | null>(null);

  // Get sales
  const { data: salesData, isLoading } = useGetCompanySales({
    page,
    limit: 10,
  });

  const sales: CompanySale[] = salesData?.data || [];
  const pagination = salesData?.pagination;

  const downloadSales = async (range: { startDate?: string; endDate?: string }) => {
    const rows = await fetchAllPages(async (downloadPage, limit) => {
      const { data } = await axiosInstance.get("/company/sales", { params: { page: downloadPage, limit, ...range } });
      return { rows: data.data || [], totalPages: data.pagination?.totalPages };
    });
    return {
      columns: [
        { label: "Date", value: (row: any) => toNepalDayAd(row.date) },
        { label: "Invoice", value: (row: any) => row.invoiceNumber || row.id?.slice(0, 8) },
        { label: "Dealer", value: (row: any) => row.dealer?.name || "—" },
        { label: "Total", value: (row: any) => Number(row.totalAmount || 0).toFixed(2) },
        { label: "Note", value: (row: any) => row.notes || "" },
      ],
      rows,
      summary: [{ label: "Total sales", value: rows.length }, { label: "Sales value", value: `Rs ${rows.reduce((sum: number, row: any) => sum + Number(row.totalAmount || 0), 0).toFixed(2)}` }],
    };
  };

  const formatCurrency = (amount: number) => {
    return `रू ${amount.toFixed(2)}`;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Sales Management</h1>
          <p className="text-sm md:text-base text-muted-foreground">
            Track and manage sales to dealers
          </p>
        </div>
        <div className="flex gap-2">
          <BusinessDownloadDialog title="sales" fileName="company-sales" getData={downloadSales} />
          <WriteButton
            onClick={() => router.push("/company/dashboard/sales/new")}
            className="bg-primary"
          >
            <Plus className="mr-2 h-4 w-4" />
            <span className="hidden sm:inline">New Sale</span>
            <span className="sm:hidden">Create</span>
          </WriteButton>
        </div>
      </div>

      {/* Sales Table */}
      <Card>
        <CardHeader className="p-3 md:p-6">
          <CardTitle className="text-base md:text-lg">Sales Records</CardTitle>
          <CardDescription className="text-xs md:text-sm">
            {pagination?.total || 0} total sales transactions
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable
            data={sales}
            loading={isLoading}
            emptyMessage="No sales found. Create your first sale to get started."
            columns={[
              {
                key: 'invoiceNumber',
                label: 'Invoice',
                width: '100px',
                render: (val, row) => <span className="font-medium">{val || `#${row.id.slice(0, 8)}`}</span>
              },
              {
                key: 'date',
                label: 'Date',
                width: '100px',
                render: (val) => <DateDisplay date={val} />
              },
              {
                key: 'dealer',
                label: 'Dealer',
                width: '140px',
                render: (val) => val?.name || '-'
              },
              {
                key: 'totalAmount',
                label: 'Amount',
                align: 'right',
                width: '100px',
                render: (val, row) => (
                  <div className="flex flex-col items-end gap-0.5">
                    <span className="font-medium">{formatCurrency(Number(val))}</span>
                    {(row.subtotalAmount != null || row.discount) && (
                      <Badge variant="outline" className="text-[10px] font-normal px-1.5 py-0">
                        Disc.
                      </Badge>
                    )}
                  </div>
                )
              },
              {
                key: 'isCredit',
                label: 'Payment',
                width: '80px',
                render: (val, row) => (
                  <Badge variant={val ? "secondary" : "default"} className="text-xs">
                    {val ? "Credit" : row.paymentMethod || "Cash"}
                  </Badge>
                )
              },
              {
                key: 'id',
                label: 'Actions',
                align: 'right',
                width: '100px',
                render: (val) => (
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0"
                      onClick={(e) => {
                        e.stopPropagation();
                        router.push(`/company/dashboard/sales/${val}`);
                      }}
                      title="View sale"
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </Button>
                    <WriteButton
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isViewOnly) return;
                        setDeleteSaleId(val as string);
                      }}
                      title="Delete sale"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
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

      <DeleteCompanySaleDialog
        saleId={deleteSaleId}
        onClose={() => setDeleteSaleId(null)}
      />
    </div>
  );
}
