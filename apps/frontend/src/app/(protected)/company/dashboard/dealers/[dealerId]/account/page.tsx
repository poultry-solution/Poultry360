"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Wallet,
  TrendingUp,
  TrendingDown,
  Calendar,
  Plus,
  Receipt,
  Image as ImageIcon,
  Trash2,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/common/components/ui/card";
import { Button } from "@/common/components/ui/button";
import { WriteButton } from "@/common/components/write-button";
import { Badge } from "@/common/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/common/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/common/components/ui/dialog";
import { Label } from "@/common/components/ui/label";
import { Input } from "@/common/components/ui/input";
import { Textarea } from "@/common/components/ui/textarea";
import { ImageUpload } from "@/common/components/ui/image-upload";
import { toast } from "sonner";
import { DateDisplay } from "@/common/components/ui/date-display";
import { DateInput } from "@/common/components/ui/date-input";
import { getNepalTodayAd, toNepalDayAd } from "@/common/lib/nepali-date";
import {
  useGetDealerAccount,
  useGetDealerAccountStatement,
  useRecordDealerPayment,
  useDeleteDealerPayment,
  useSetDealerBalanceLimit,
} from "@/fetchers/company/companyDealerAccountQueries";
import { CompanyCashAccountField } from "@/components/company/CompanyCashAccountField";
import { CashflowDeleteConfirmDialog } from "@/components/cashflow/CashflowDeleteConfirmDialog";
import { formatPaymentMethod } from "@/common/lib/paymentMethod";
import axiosInstance from "@/common/lib/axios";
import { BusinessDownloadDialog, fetchAllPages } from "@/components/downloads/BusinessDownloadDialog";
import { useIsViewOnly } from "@/common/store/store";

export default function DealerAccountPage() {
  const params = useParams();
  const router = useRouter();
  const dealerId = params.dealerId as string;
  const isViewOnly = useIsViewOnly();

  const [activeTab, setActiveTab] = useState("sales");
  const [isPaymentDialogOpen, setIsPaymentDialogOpen] = useState(false);
  const [isEditingLimit, setIsEditingLimit] = useState(false);
  const [newBalanceLimit, setNewBalanceLimit] = useState<string>("");
  const [paymentData, setPaymentData] = useState({
    amount: 0,
    accountId: "",
    paymentDate: getNepalTodayAd(),
    notes: "",
    reference: "",
    receiptImageUrl: "",
  });

  // Queries
  const { data: account, isLoading: accountLoading } =
    useGetDealerAccount(dealerId);
  const { data: statement, isLoading: statementLoading } =
    useGetDealerAccountStatement(dealerId);

  // Mutations
  const recordPaymentMutation = useRecordDealerPayment();
  const deletePaymentMutation = useDeleteDealerPayment();
  const [paymentToDelete, setPaymentToDelete] = useState<{ id: string; amount: number } | null>(null);

  const handleDeletePayment = async (password: string) => {
    if (!paymentToDelete) return;
    if (isViewOnly) return;
    try {
      await deletePaymentMutation.mutateAsync({ dealerId, paymentId: paymentToDelete.id, password });
      toast.success("Payment deleted");
      setPaymentToDelete(null);
    } catch (error: any) {
      toast.error(error.response?.data?.message || "Could not delete the payment");
    }
  };
  const setBalanceLimitMutation = useSetDealerBalanceLimit();

  const handleUpdateBalanceLimit = async () => {
    if (isViewOnly) return;
    try {
      await setBalanceLimitMutation.mutateAsync({
        dealerId,
        balanceLimit: newBalanceLimit ? parseFloat(newBalanceLimit) : null,
      });
      toast.success("Balance limit updated successfully");
      setIsEditingLimit(false);
    } catch (error: any) {
      toast.error(error.response?.data?.message || "Failed to update balance limit");
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isViewOnly) return;

    if (paymentData.amount <= 0) {
      toast.error("Amount must be greater than 0");
      return;
    }

    try {
      await recordPaymentMutation.mutateAsync({
        dealerId,
        amount: paymentData.amount,
        accountId: paymentData.accountId || undefined,
        paymentDate: new Date(paymentData.paymentDate),
        notes: paymentData.notes,
        reference: paymentData.reference,
        receiptImageUrl: paymentData.receiptImageUrl || undefined,
      });
      toast.success("Payment recorded successfully");
      setIsPaymentDialogOpen(false);
      setPaymentData({
        amount: 0,
        accountId: "",
        paymentDate: getNepalTodayAd(),
        notes: "",
        reference: "",
        receiptImageUrl: "",
      });
    } catch (error: any) {
      toast.error(error.response?.data?.message || "Failed to record payment");
    }
  };

  const formatCurrency = (amount: number) => {
    return `रू ${amount.toFixed(2)}`;
  };

  const downloadStatement = async (range: { startDate?: string; endDate?: string }) => {
    const records = await fetchAllPages(async (page, limit) => {
      const { data } = await axiosInstance.get(`/company/dealers/${dealerId}/statement`, { params: { page, limit, ...range } });
      return { rows: data.data?.transactions || [], totalPages: data.data?.pagination?.totalPages };
    });
    const rows = records.map((row: any) => ({
      ...row,
      label: row.type === "SALE" ? "Sale" : "Payment",
    })).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const columns = [
        { label: "Date", value: (row: any) => toNepalDayAd(row.date) },
        { label: "Type", value: (row: any) => row.label },
        { label: "Reference", value: (row: any) => row.reference || "" },
        { label: "Amount", value: (row: any) => Number(row.amount || 0).toFixed(2) },
        { label: "Method", value: (row: any) => formatPaymentMethod(row.paymentMethod) },
        { label: "Note", value: (row: any) => row.notes || "" },
      ];
    return {
      sections: [
        { title: "Sales", columns, rows: rows.filter((row: any) => row.type === "SALE") },
        { title: "Payments", columns, rows: rows.filter((row: any) => row.type !== "SALE") },
      ],
      summary: [{ label: "Current balance", value: `Rs ${Number(account?.balance || 0).toFixed(2)}` }, { label: "Sales", value: `Rs ${Number(account?.totalSales || 0).toFixed(2)}` }, { label: "Payments", value: `Rs ${Number(account?.totalPayments || 0).toFixed(2)}` }],
    };
  };

  if (accountLoading || statementLoading) {
    return (
      <div className="space-y-6">
        <div className="text-center py-8">Loading account details...</div>
      </div>
    );
  }

  const balanceAfterPayment = account
    ? account.balance - paymentData.amount
    : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push("/company/dashboard/dealers")}
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back to Dealers
            </Button>
          </div>
          <h1 className="text-3xl font-bold tracking-tight">
            {account?.dealer.name} - Account
          </h1>
          <p className="text-muted-foreground">
            {account?.dealer.contact} • {account?.dealer.address}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {account ? <BusinessDownloadDialog title={`${account.dealer.name} statement`} fileName={`${account.dealer.name}-statement`} getData={downloadStatement} /> : null}
          <WriteButton onClick={() => setIsPaymentDialogOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            Record Payment
          </WriteButton>
        </div>
      </div>

      {/* Account Summary Cards */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              Current Balance
            </CardTitle>
            <Wallet className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div
              className={`text-2xl font-bold ${(account?.balance || 0) > 0
                ? "text-red-600"
                : (account?.balance || 0) < 0
                  ? "text-green-600"
                  : ""
                }`}
            >
              {formatCurrency(account?.balance || 0)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {(account?.balance || 0) > 0
                ? "Outstanding"
                : (account?.balance || 0) < 0
                  ? "Advance/Credit"
                  : "Settled"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Sales</CardTitle>
            <TrendingUp className="h-4 w-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {formatCurrency(account?.totalSales || 0)}
            </div>
            {account?.lastSaleDate && (
              <p className="text-xs text-muted-foreground mt-1">
                Last: <DateDisplay date={account.lastSaleDate} />
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              Total Payments
            </CardTitle>
            <TrendingDown className="h-4 w-4 text-green-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {formatCurrency(account?.totalPayments || 0)}
            </div>
            {account?.lastPaymentDate && (
              <p className="text-xs text-muted-foreground mt-1">
                Last: <DateDisplay date={account.lastPaymentDate} />
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              Payment Rate
            </CardTitle>
            <Calendar className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {account?.totalSales
                ? Math.round(
                  ((account?.totalPayments || 0) / account.totalSales) * 100
                )
                : 0}
              %
            </div>
            <p className="text-xs text-muted-foreground mt-1">Paid vs Sold</p>
          </CardContent>
        </Card>
      </div>

      {/* Balance Limit Card */}
      <Card>
        <CardHeader>
          <CardTitle>Balance Limit</CardTitle>
          <CardDescription>
            Set a maximum balance limit for this dealer
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isEditingLimit ? (
            <div className="space-y-4">
              <div>
                <Label htmlFor="balanceLimit">Balance Limit</Label>
                <Input
                  id="balanceLimit"
                  type="number"
                  min="0"
                  step="0.01"
                  value={newBalanceLimit}
                  onChange={(e) => setNewBalanceLimit(e.target.value)}
                  placeholder="Enter limit (leave empty for no limit)"
                />
              </div>
              <div className="flex gap-2">
                <WriteButton
                  onClick={handleUpdateBalanceLimit}
                  disabled={setBalanceLimitMutation.isPending}
                >
                  {setBalanceLimitMutation.isPending ? "Saving..." : "Save"}
                </WriteButton>
                <Button variant="outline" onClick={() => setIsEditingLimit(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <div>
                <p className="text-2xl font-bold">
                  {account?.balanceLimit != null
                    ? `रू ${Number(account.balanceLimit).toFixed(2)}`
                    : "No Limit"}
                </p>
                {account?.balanceLimitSetAt && (
                  <p className="text-xs text-muted-foreground">
                    Last updated:{" "}
                    <DateDisplay date={account.balanceLimitSetAt} />
                  </p>
                )}
              </div>
              <WriteButton
                onClick={() => {
                  setNewBalanceLimit(
                    account?.balanceLimit?.toString() ?? ""
                  );
                  setIsEditingLimit(true);
                }}
              >
                Edit Limit
              </WriteButton>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Opening Balance Card */}
      <Card>
        <CardHeader>
          <CardTitle>Opening balance</CardTitle>
          <CardDescription>
            Current starting balance applied to this dealer account.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <p className="text-2xl font-bold">
            {formatCurrency(
              Math.abs(
                Number((account as any)?.openingBalanceCurrent ?? 0)
              )
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            {Number((account as any)?.openingBalanceCurrent ?? 0) > 0
              ? "Dealer owes company"
              : Number((account as any)?.openingBalanceCurrent ?? 0) < 0
                ? "Company owes dealer (advance/credit)"
                : "Not set"}
          </p>
        </CardContent>
      </Card>

      {/* Account Statement with Tabs */}
      <Card>
        <CardHeader>
          <CardTitle>Account Statement</CardTitle>
          <CardDescription>
            Sales and payment transaction history
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="sales">
                Sales ({statement?.sales?.length || 0})
              </TabsTrigger>
              <TabsTrigger value="payments">
                Payments ({statement?.payments?.length || 0})
              </TabsTrigger>
            </TabsList>

            {/* Sales Tab */}
            <TabsContent value="sales" className="mt-4">
              {!statement || !statement.sales || statement.sales.length === 0 ? (
                <div className="text-center py-8">
                  <Receipt className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                  <h3 className="text-lg font-semibold mb-2">No sales yet</h3>
                  <p className="text-muted-foreground">
                    Sales will appear here once recorded
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {statement.sales.map((sale) => {
                    const hasDiscount =
                      sale.subtotalAmount != null &&
                      sale.discountType &&
                      Number(sale.subtotalAmount) > Number(sale.amount);
                    return (
                      <div
                        key={sale.id}
                        className="flex items-center justify-between p-4 border rounded-lg hover:bg-accent/50"
                      >
                        <div className="flex items-start gap-3">
                          <div className="p-2 rounded-lg bg-blue-100">
                            <Receipt className="h-5 w-5 text-blue-600" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <p className="font-medium">Sale</p>
                              {sale.invoiceNumber && (
                                <Badge variant="outline" className="text-xs">
                                  {sale.invoiceNumber}
                                </Badge>
                              )}
                              {hasDiscount && (
                                <Badge variant="secondary" className="text-xs bg-green-100 text-green-800 border-green-200">
                                  Discount applied
                                </Badge>
                              )}
                            </div>
                            <p className="text-sm text-muted-foreground">
                              <DateDisplay date={sale.date} />
                            </p>
                            {hasDiscount && (
                              <p className="text-xs text-muted-foreground mt-1">
                                Original {formatCurrency(sale.subtotalAmount!)}
                                {sale.discountType === "PERCENT"
                                  ? ` → ${sale.discountValue}% off`
                                  : ` → रू ${Number(sale.discountValue ?? 0).toFixed(2)} off`}
                                {" "}· Amount: {formatCurrency(sale.amount)}
                              </p>
                            )}
                            {sale.notes && (
                              <p className="text-sm text-muted-foreground mt-1">
                                {sale.notes}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-lg font-bold text-red-600">
                            +{formatCurrency(sale.amount)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </TabsContent>

            {/* Payments Tab */}
            <TabsContent value="payments" className="mt-4">
              {!statement || !statement.payments || statement.payments.length === 0 ? (
                <div className="text-center py-8">
                  <Wallet className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                  <h3 className="text-lg font-semibold mb-2">No payments yet</h3>
                  <p className="text-muted-foreground">
                    Payments will appear here once recorded
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {statement.payments.map((payment) => (
                    <div
                      key={payment.id}
                      className="flex items-center justify-between p-4 border rounded-lg hover:bg-accent/50"
                    >
                      <div className="flex items-start gap-3">
                        <div className="p-2 rounded-lg bg-green-100">
                          <Wallet className="h-5 w-5 text-green-600" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-medium">Payment</p>
                            {payment.reference && (
                              <Badge variant="outline" className="text-xs">
                                {payment.reference}
                              </Badge>
                            )}
                            <Badge variant="outline" className="text-xs">
                              {formatPaymentMethod(payment.paymentMethod)}
                            </Badge>
                          </div>
                          <p className="text-sm text-muted-foreground">
                            <DateDisplay date={payment.paymentDate} />
                          </p>
                          {payment.notes && (
                            <p className="text-sm text-muted-foreground mt-1">
                              {payment.notes}
                            </p>
                          )}
                          {(payment.receiptImageUrl || payment.proofImageUrl) && (
                            <a
                              href={payment.receiptImageUrl || payment.proofImageUrl || "#"}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1"
                            >
                              <Badge variant="secondary" className="text-xs mt-1 cursor-pointer hover:bg-green-100">
                                <ImageIcon className="h-3 w-3 mr-1" />
                                View Receipt
                              </Badge>
                            </a>
                          )}
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-lg font-bold text-green-600">
                          -{formatCurrency(payment.amount)}
                        </p>
                        <p className="text-xs text-gray-700">
                          Balance: {formatCurrency(payment.balanceAfter)}
                        </p>
                        <WriteButton
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="mt-1 h-7 px-2 text-red-600 hover:text-red-700"
                          onClick={() => setPaymentToDelete({ id: payment.id, amount: payment.amount })}
                        >
                          <Trash2 className="mr-1 h-3.5 w-3.5" />
                          Delete
                        </WriteButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <CashflowDeleteConfirmDialog
        open={paymentToDelete !== null}
        onOpenChange={(open) => !open && setPaymentToDelete(null)}
        title="Delete this payment?"
        description={
          paymentToDelete
            ? `रू ${paymentToDelete.amount.toFixed(2)} will be removed. The dealer's balance and Cash & Bank go back to how they were before this payment.`
            : ""
        }
        confirmLabel="Delete payment"
        submitting={deletePaymentMutation.isPending}
        onConfirm={handleDeletePayment}
      />

      {/* Record Payment Dialog */}
      <Dialog open={isPaymentDialogOpen} onOpenChange={setIsPaymentDialogOpen}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <form onSubmit={handleRecordPayment}>
            <DialogHeader>
              <DialogTitle>Record Payment</DialogTitle>
              <DialogDescription>
                Record a payment received from {account?.dealer.name}
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-4 py-4">
              {/* Current Balance */}
              <div className="p-4 bg-muted rounded-lg">
                <div className="flex justify-between items-center mb-2">
                  <span className="text-sm font-medium">Current Balance</span>
                  <span
                    className={`text-xl font-bold ${(account?.balance || 0) > 0 ? "text-red-600" : "text-green-600"
                      }`}
                  >
                    {formatCurrency(account?.balance || 0)}
                  </span>
                </div>
                {paymentData.amount > 0 && (
                  <>
                    <div className="flex justify-between items-center text-sm">
                      <span className="text-muted-foreground">
                        After Payment
                      </span>
                      <span
                        className={`font-bold ${balanceAfterPayment > 0
                          ? "text-red-600"
                          : balanceAfterPayment < 0
                            ? "text-green-600"
                            : ""
                          }`}
                      >
                        {formatCurrency(balanceAfterPayment)}
                      </span>
                    </div>
                    {balanceAfterPayment < 0 && (
                      <p className="text-xs text-green-600 mt-1">
                        This will create an advance/credit of{" "}
                        {formatCurrency(Math.abs(balanceAfterPayment))}
                      </p>
                    )}
                  </>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="amount">Amount *</Label>
                <Input
                  id="amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={paymentData.amount || ""}
                  onChange={(e) =>
                    setPaymentData({
                      ...paymentData,
                      amount: parseFloat(e.target.value) || 0,
                    })
                  }
                  placeholder="0.00"
                  required
                  autoFocus
                />
              </div>

              <CompanyCashAccountField
                label="Received into"
                value={paymentData.accountId}
                onChange={(id) => setPaymentData((prev) => ({ ...prev, accountId: id }))}
              />

              <div className="space-y-2">
                <DateInput
                  label="Payment Date"
                  value={paymentData.paymentDate}
                  max={getNepalTodayAd()}
                  onChange={(val) =>
                    setPaymentData({ ...paymentData, paymentDate: val })
                  }
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="reference">Reference Number</Label>
                <Input
                  id="reference"
                  value={paymentData.reference}
                  onChange={(e) =>
                    setPaymentData({ ...paymentData, reference: e.target.value })
                  }
                  placeholder="Transaction ID, Receipt #, etc."
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="notes">Notes</Label>
                <Textarea
                  id="notes"
                  value={paymentData.notes}
                  onChange={(e) =>
                    setPaymentData({ ...paymentData, notes: e.target.value })
                  }
                  placeholder="Additional notes..."
                  rows={2}
                />
              </div>

              <div className="space-y-2">
                <Label>Payment Receipt (Optional)</Label>
                <ImageUpload
                  value={paymentData.receiptImageUrl}
                  onChange={(url) =>
                    setPaymentData({ ...paymentData, receiptImageUrl: url })
                  }
                  folder="payment-receipts"
                  placeholder="Upload payment receipt image"
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsPaymentDialogOpen(false)}
                disabled={recordPaymentMutation.isPending}
              >
                Cancel
              </Button>
              <WriteButton type="submit" disabled={recordPaymentMutation.isPending}>
                {recordPaymentMutation.isPending
                  ? "Recording..."
                  : "Record Payment"}
              </WriteButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
