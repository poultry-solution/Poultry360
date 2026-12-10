import { Request, Response } from "express";
import { Prisma, TransactionType } from "@prisma/client";
import prisma from "../utils/prisma";
import { parseDealerSaleDateRange, parseNepalBoundary } from "../utils/dealerSaleDateRange";
import { DealerService } from "../services/dealerService";
import { getDealerSalesTrend } from "../services/dealerSalesTrendService";
import bcrypt from "bcrypt";
import { writeBusinessAudit } from "../services/businessAuditService";
import { cleanupUploadedImages } from "../utils/cloudinary";
import {
  ACCOUNT_FEATURE_DEFINITIONS,
  ACCOUNT_FEATURE_KEYS,
  isAccountFeatureEnabled,
} from "../services/accountFeatureService";
import {
  deleteBroilerSettlementMovements,
  ensureCashAccountId,
  postBroilerSettlementPayoutMovement,
} from "../services/dealerCashflowAutoPost";
import { derivePaymentMethodFromAccountType } from "../common/cashflow/paymentMethod";

// ==================== CREATE DEALER SALE ====================
export const createDealerSale = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;

    const {
      customerId,
      items,
      paidAmount,
      paymentMethod,
      notes,
      date,
      discount,
      invoiceNumber,
      isChickenSale = false,
      sourceFarmerId,
    } = req.body;

    // Validation
    if (!items || items.length === 0) {
      return res.status(400).json({
        message: "At least one item is required",
      });
    }

    if (!customerId) {
      return res.status(400).json({
        message: "Customer ID is required",
      });
    }

    if (paidAmount < 0) {
      return res.status(400).json({
        message: "Paid amount cannot be negative",
      });
    }

    if (typeof isChickenSale !== "boolean") {
      return res.status(400).json({ message: "Broiler sale flag must be a boolean" });
    }

    if (
      isChickenSale &&
      !(await isAccountFeatureEnabled(
        userId!,
        ACCOUNT_FEATURE_KEYS.DEALER_BROILER_SALES_AND_SETTLEMENTS
      ))
    ) {
      const featureKey = ACCOUNT_FEATURE_KEYS.DEALER_BROILER_SALES_AND_SETTLEMENTS;
      return res.status(403).json({
        code: "ACCOUNT_FEATURE_DISABLED",
        featureKey,
        message: `${ACCOUNT_FEATURE_DEFINITIONS[featureKey].name} is not enabled for this account`,
      });
    }

    if (isChickenSale && !sourceFarmerId) {
      return res.status(400).json({ message: "Source farmer is required for broiler sales" });
    }

    if (isChickenSale && sourceFarmerId === customerId) {
      return res.status(400).json({ message: "Source farmer and buyer must be different customers" });
    }

    if (isChickenSale && items.some((item: any) =>
      item.broilerCount !== undefined &&
      item.broilerCount !== null &&
      (!Number.isSafeInteger(Number(item.broilerCount)) || Number(item.broilerCount) <= 0)
    )) {
      return res.status(400).json({ message: "Broiler count must be a positive whole number" });
    }

    // Get the dealer record
    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
    });

    if (!dealer) {
      return res.status(404).json({ message: "Dealer not found" });
    }

    // Restrict dealer sales to manual customers only.
    const customer = await prisma.customer.findFirst({
      where: {
        id: customerId,
        userId: userId as string,
        farmerId: null,
      },
      select: { id: true, name: true },
    });

    if (!customer) {
      return res.status(404).json({ message: "Customer not found" });
    }

    if (isChickenSale) {
      const sourceFarmer = await prisma.customer.findFirst({
        where: {
          id: sourceFarmerId,
          userId: userId as string,
          farmerId: null,
        },
        select: { id: true },
      });

      if (!sourceFarmer) {
        return res.status(404).json({ message: "Source farmer not found" });
      }
    }

    const sale = await DealerService.createDealerSale({
      dealerId: dealer.id,
      customerId,
      items,
      paidAmount: Number(paidAmount),
      paymentMethod,
      notes,
      date: date ? new Date(date) : new Date(),
      discount:
        discount && discount.value > 0
          ? { type: discount.type, value: Number(discount.value) }
          : undefined,
      invoiceNumber: invoiceNumber?.trim() || undefined,
      isChickenSale,
      sourceFarmerId: isChickenSale ? sourceFarmerId : undefined,
      cashbookAccountId:
        typeof req.body?.accountId === "string" && req.body.accountId.trim()
          ? req.body.accountId.trim()
          : undefined,
      cashbookRecordedById:
        req.actorType === "STAFF" ? req.staffUserId ?? userId! : userId!,
      cashbookCustomerName: customer.name,
    });
    if (!sale) throw new Error("Sale was not created");

    await writeBusinessAudit(req, {
      action: isChickenSale ? "dealer.broiler_sale.created" : "dealer.sale.created",
      targetType: "DealerSale",
      targetId: sale.id,
      description: isChickenSale ? "Recorded a Broiler sale" : "Recorded a product sale",
      businessType: "DEALER",
      businessId: dealer.id,
      metadata: { totalAmount: Number(sale.totalAmount), paidAmount: Number(sale.paidAmount), itemCount: items.length },
    });

    return res.status(201).json({
      success: true,
      data: sale,
      message: "Sale created successfully",
    });
  } catch (error: any) {
    if (error?.code === "P2034") {
      return res.status(409).json({
        message: "Another sale was being saved at the same time. Please try again.",
      });
    }
    console.error("Create dealer sale error:", error);
    return res.status(400).json({ message: error.message || "Internal server error" });
  }
};

// ==================== CREATE SUPPLIER SETTLEMENT SALE ====================
// This endpoint is feature-gated in the router. Unlike a normal Dealer sale,
// it deliberately does not accept or create a customer, cash payment, or
// customer ledger transaction.
export const createSupplierSettlementSale = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const { manualCompanyId, items, notes, date, invoiceNumber, customerId, paidAmount, paymentMethod, discount } = req.body;

    if (!manualCompanyId || typeof manualCompanyId !== "string") {
      return res.status(400).json({ message: "Active manual company supplier is required" });
    }
    if (customerId) {
      return res.status(400).json({ message: "Supplier settlement sales cannot be linked to a customer" });
    }
    if (paidAmount !== undefined && Number(paidAmount) !== 0) {
      return res.status(400).json({ message: "Supplier settlement sales do not accept a cash payment" });
    }
    if (paymentMethod) {
      return res.status(400).json({ message: "Supplier settlement sales do not accept a payment method" });
    }
    if (discount) {
      return res.status(400).json({ message: "Supplier settlement sales do not support discounts" });
    }

    const saleDate = date ? new Date(date) : new Date();
    if (Number.isNaN(saleDate.getTime())) {
      return res.status(400).json({ message: "A valid sale date is required" });
    }

    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
      select: { id: true },
    });
    if (!dealer) return res.status(404).json({ message: "Dealer not found" });

    const sale = await DealerService.createSupplierSettlementSale({
      dealerId: dealer.id,
      manualCompanyId,
      items,
      notes: typeof notes === "string" ? notes : undefined,
      date: saleDate,
      invoiceNumber: typeof invoiceNumber === "string" ? invoiceNumber : undefined,
    });
    if (!sale) throw new Error("Supplier settlement sale was not created");

    await writeBusinessAudit(req, {
      action: "dealer.supplier_settlement_sale.created",
      targetType: "DealerSale",
      targetId: sale.id,
      description: "Recorded a supplier settlement sale",
      businessType: "DEALER",
      businessId: dealer.id,
      metadata: {
        manualCompanyId,
        totalAmount: Number(sale.totalAmount),
        itemCount: Array.isArray(items) ? items.length : 0,
      },
    });

    return res.status(201).json({
      success: true,
      data: sale,
      message: "Supplier settlement sale created successfully",
    });
  } catch (error: any) {
    if (error?.code === "P2034") {
      return res.status(409).json({
        message: "Another supplier settlement was being saved at the same time. Please try again.",
      });
    }
    console.error("Create supplier settlement sale error:", error);
    return res.status(400).json({ message: error.message || "Internal server error" });
  }
};

// ==================== CREATE BULK BROILER SALES ====================
// All-or-nothing: one source farmer, N buyer rows, N `DealerSale` records in
// one serializable transaction. If any row fails validation the whole batch
// is rejected and nothing is persisted. The caller sees a per-row error map
// so the frontend can highlight exactly which rows need fixing.
const MAX_BULK_BROILER_ROWS = 50;
const PAYMENT_METHODS = ["CASH", "BANK_TRANSFER", "CHEQUE", "OTHER"] as const;
const INVOICE_FORMAT = /^[A-Za-z0-9/\-_. ]{1,50}$/;

export const createBulkBroilerSales = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const { sourceFarmerId, rows } = req.body as {
      sourceFarmerId?: string;
      rows?: Array<any>;
    };

    if (!sourceFarmerId || typeof sourceFarmerId !== "string") {
      return res.status(400).json({ message: "Source farmer is required" });
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ message: "At least one buyer row is required" });
    }
    if (rows.length > MAX_BULK_BROILER_ROWS) {
      return res.status(400).json({
        message: `Too many rows — the limit is ${MAX_BULK_BROILER_ROWS} per request`,
      });
    }

    // Resolve dealer.
    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
      select: { id: true },
    });
    if (!dealer) return res.status(404).json({ message: "Dealer not found" });

    // Resolve source farmer (must be a manual customer owned by this dealer).
    const sourceFarmer = await prisma.customer.findFirst({
      where: { id: sourceFarmerId, userId: userId as string, farmerId: null },
      select: { id: true },
    });
    if (!sourceFarmer) {
      return res.status(400).json({
        message: "Source farmer not found",
        errors: { sourceFarmerId: "Source farmer not found" },
      });
    }

    // Batch-fetch every buyer referenced; cross-tenant leakage is prevented
    // here (buyers must belong to the caller's user) once, not per-row.
    const buyerIds = Array.from(
      new Set(
        rows.map((r) => (typeof r?.buyerId === "string" ? r.buyerId : "")).filter(Boolean)
      )
    );
    const existingBuyers = buyerIds.length
      ? await prisma.customer.findMany({
          where: { id: { in: buyerIds }, userId: userId as string, farmerId: null },
          select: { id: true, name: true },
        })
      : [];
    const buyerIdSet = new Set(existingBuyers.map((c) => c.id));
    const buyerNameById = new Map(existingBuyers.map((c) => [c.id, c.name]));

    // Collect per-row validation errors; also run the custom-invoice-in-batch
    // uniqueness check before touching the DB.
    const rowErrors: Record<number, string[]> = {};
    const addError = (i: number, msg: string) => {
      (rowErrors[i] = rowErrors[i] || []).push(msg);
    };
    const seenInvoices = new Map<string, number>();
    const normalisedRows: Array<any> = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] ?? {};
      // Buyer.
      const buyerId = typeof r.buyerId === "string" ? r.buyerId : "";
      if (!buyerId) addError(i, "Buyer is required");
      else if (!buyerIdSet.has(buyerId)) addError(i, "Buyer not found");
      else if (buyerId === sourceFarmerId) addError(i, "Buyer must be different from source farmer");

      // Weight & rate.
      const weightKg = Number(r.weightKg);
      if (!Number.isFinite(weightKg) || weightKg <= 0) addError(i, "Weight must be greater than 0");
      const ratePerKg = Number(r.ratePerKg);
      if (!Number.isFinite(ratePerKg) || ratePerKg <= 0) addError(i, "Rate must be greater than 0");

      // Broiler count (optional).
      let broilerCount: number | null = null;
      if (r.broilerCount !== undefined && r.broilerCount !== null && r.broilerCount !== "") {
        const bc = Number(r.broilerCount);
        if (!Number.isSafeInteger(bc) || bc <= 0) {
          addError(i, "Broiler count must be a positive whole number");
        } else broilerCount = bc;
      }

      // Discount (optional).
      let discount: { type: "PERCENT" | "FLAT"; value: number } | null = null;
      if (r.discount && typeof r.discount === "object") {
        const dType = r.discount.type;
        const dValue = Number(r.discount.value);
        if (dType !== "PERCENT" && dType !== "FLAT") {
          addError(i, "Discount type must be PERCENT or FLAT");
        } else if (!Number.isFinite(dValue) || dValue < 0) {
          addError(i, "Discount value cannot be negative");
        } else if (dType === "PERCENT" && dValue > 100) {
          addError(i, "Discount percent cannot exceed 100");
        } else if (
          dType === "FLAT" &&
          Number.isFinite(weightKg) &&
          Number.isFinite(ratePerKg) &&
          dValue > weightKg * ratePerKg
        ) {
          addError(i, "Flat discount cannot exceed line subtotal");
        } else if (dValue > 0) {
          discount = { type: dType, value: dValue };
        }
      }

      // Compute post-discount line total so we can validate paid.
      let lineTotal = 0;
      if (Number.isFinite(weightKg) && Number.isFinite(ratePerKg) && weightKg > 0 && ratePerKg > 0) {
        const sub = Math.round(weightKg * ratePerKg * 100) / 100;
        const disc = discount
          ? discount.type === "PERCENT"
            ? Math.round((Math.min(100, discount.value) / 100) * sub * 100) / 100
            : Math.min(discount.value, sub)
          : 0;
        lineTotal = Math.round((sub - disc) * 100) / 100;
      }

      // Paid.
      const paidAmount = Number(r.paidAmount);
      if (!Number.isFinite(paidAmount) || paidAmount < 0) addError(i, "Paid cannot be negative");
      else if (lineTotal > 0 && paidAmount > lineTotal) addError(i, "Paid cannot exceed line total");

      // Payment method.
      const paymentMethod = typeof r.paymentMethod === "string" ? r.paymentMethod : "CASH";
      if (!PAYMENT_METHODS.includes(paymentMethod as any)) addError(i, "Invalid payment method");

      // Per-row payment account (optional). Overrides the batch's
      // cashbookAccountId when present. Must belong to this owner and not be
      // archived — validated in bulk after the loop so we only hit the DB once.
      const rowAccountId =
        typeof r.accountId === "string" && r.accountId.trim()
          ? r.accountId.trim()
          : null;

      // Custom invoice (optional).
      let invoiceNumber: string | null = null;
      if (typeof r.invoiceNumber === "string" && r.invoiceNumber.trim()) {
        const trimmed = r.invoiceNumber.trim();
        if (!INVOICE_FORMAT.test(trimmed)) {
          addError(i, "Invoice number has invalid characters or is too long");
        } else {
          const prevIdx = seenInvoices.get(trimmed);
          if (prevIdx !== undefined) {
            addError(i, `Invoice number duplicates row ${prevIdx + 1}`);
            addError(prevIdx, `Invoice number duplicates row ${i + 1}`);
          } else {
            seenInvoices.set(trimmed, i);
          }
          invoiceNumber = trimmed;
        }
      }

      // Date.
      const date = r.date ? new Date(r.date) : new Date();
      if (Number.isNaN(date.getTime())) addError(i, "Invalid date");

      // Notes.
      const notes = typeof r.notes === "string" && r.notes.trim() ? r.notes.trim() : null;

      normalisedRows.push({
        buyerId,
        buyerName: buyerNameById.get(buyerId) ?? undefined,
        weightKg,
        broilerCount,
        ratePerKg,
        discount,
        paidAmount,
        paymentMethod,
        accountId: rowAccountId,
        notes,
        invoiceNumber,
        date,
      });
    }

    // Validate per-row + batch-level cashbook account ids in a single query.
    // Any id that doesn't belong to this owner or is archived gets flagged as
    // a per-row 400 (row-level) or batch-level 400 (cashbookAccountId case).
    const batchAccountRaw =
      typeof req.body?.accountId === "string" && req.body.accountId.trim()
        ? req.body.accountId.trim()
        : null;
    const referencedAccountIds = new Set<string>();
    if (batchAccountRaw) referencedAccountIds.add(batchAccountRaw);
    for (const nr of normalisedRows) {
      if (nr.accountId) referencedAccountIds.add(nr.accountId);
    }
    let validAccountIdSet = new Set<string>();
    if (referencedAccountIds.size > 0) {
      const accRows = await prisma.cashAccount.findMany({
        where: {
          id: { in: Array.from(referencedAccountIds) },
          userId: userId as string,
          archivedAt: null,
        },
        select: { id: true },
      });
      validAccountIdSet = new Set(accRows.map((a) => a.id));
    }
    for (let i = 0; i < normalisedRows.length; i++) {
      const nr = normalisedRows[i];
      if (nr.accountId && !validAccountIdSet.has(nr.accountId)) {
        addError(i, "Payment account not found or archived");
      }
    }
    if (batchAccountRaw && !validAccountIdSet.has(batchAccountRaw)) {
      return res.status(400).json({
        success: false,
        message: "The selected payment account was not found or is archived",
        errors: { accountId: ["Account not found or archived"] },
      });
    }

    // Custom invoice numbers that collide with an EXISTING dealer sale.
    // We check up-front and surface the result as a per-row 400 so the
    // frontend can highlight exactly which row needs its invoice changed
    // (the P2002 catch below is kept only as a race-condition safety net).
    const customInvoices = normalisedRows
      .map((r, i) => ({ invoiceNumber: r.invoiceNumber, i }))
      .filter((x) => !!x.invoiceNumber) as Array<{ invoiceNumber: string; i: number }>;
    if (customInvoices.length > 0) {
      const existingInvoiceRows = await prisma.dealerSale.findMany({
        where: {
          dealerId: dealer.id,
          invoiceNumber: { in: customInvoices.map((x) => x.invoiceNumber) },
        },
        select: { invoiceNumber: true },
      });
      const taken = new Set(existingInvoiceRows.map((r) => r.invoiceNumber));
      for (const { invoiceNumber, i } of customInvoices) {
        if (taken.has(invoiceNumber)) {
          addError(i, `Invoice "${invoiceNumber}" already exists for this dealer`);
        }
      }
    }

    // Optional "What you bought from the farmer" block. Purely informational;
    // not referenced by settlement logic. Validate pre-transaction and
    // fail-fast — if invalid, the whole batch is rejected (consistent with
    // the all-or-nothing contract for sales).
    const purchaseErrors: string[] = [];
    let purchaseInput: {
      weightKg: number;
      ratePerKg: number;
      totalCost: number;
      broilerCount: number | null;
      notes: string | null;
    } | null = null;
    const rawPurchase = (req.body as any)?.purchase;
    if (rawPurchase && typeof rawPurchase === "object") {
      const pw = Number(rawPurchase.weightKg);
      const pr = Number(rawPurchase.ratePerKg);
      const pc = Number(rawPurchase.totalCost);
      if (!Number.isFinite(pw) || pw <= 0) purchaseErrors.push("Weight must be greater than 0");
      if (!Number.isFinite(pr) || pr <= 0) purchaseErrors.push("Rate must be greater than 0");
      if (!Number.isFinite(pc) || pc <= 0) purchaseErrors.push("Total cost must be greater than 0");
      let pb: number | null = null;
      if (
        rawPurchase.broilerCount !== undefined &&
        rawPurchase.broilerCount !== null &&
        rawPurchase.broilerCount !== ""
      ) {
        const bc = Number(rawPurchase.broilerCount);
        if (!Number.isSafeInteger(bc) || bc <= 0) {
          purchaseErrors.push("Bird count must be a positive whole number");
        } else pb = bc;
      }
      const pn =
        typeof rawPurchase.notes === "string" && rawPurchase.notes.trim()
          ? rawPurchase.notes.trim()
          : null;
      if (purchaseErrors.length === 0) {
        purchaseInput = {
          weightKg: pw,
          ratePerKg: pr,
          totalCost: pc,
          broilerCount: pb,
          notes: pn,
        };
      }
    }

    const hasRowErrors = Object.keys(rowErrors).length > 0;
    if (hasRowErrors || purchaseErrors.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Fix the highlighted rows",
        errors: {
          ...(hasRowErrors ? { rows: rowErrors } : {}),
          ...(purchaseErrors.length > 0 ? { purchase: purchaseErrors } : {}),
        },
      });
    }

    // Validation clean — hand off to the atomic service.
    const { sales: createdSales, purchase: createdPurchase } =
      await DealerService.createBulkBroilerSales({
        dealerId: dealer.id,
        sourceFarmerId,
        rows: normalisedRows,
        purchase: purchaseInput,
        cashbookAccountId:
          typeof req.body?.accountId === "string" && req.body.accountId.trim()
            ? req.body.accountId.trim()
            : undefined,
        cashbookRecordedById:
          req.actorType === "STAFF" ? req.staffUserId ?? userId! : userId!,
      });

    // Audit for the whole batch. The sales + optional purchase are already
    // committed by the atomic service above, so a failure HERE must not
    // make the client think the save failed — otherwise the client retries
    // and we end up with duplicate sales/purchases. Treat audit as
    // best-effort and log any failure with the saleIds so an operator can
    // reconcile. (The create+audit transactions on the standalone purchase
    // + delete endpoints are a separate story: those wrap both writes in
    // one tx so audit failure rolls back the write too.)
    const totalAmount = createdSales.reduce((s, x) => s + x.totalAmount, 0);
    const totalPaid = createdSales.reduce((s, x) => s + x.paidAmount, 0);
    try {
      await writeBusinessAudit(req, {
        action: "dealer.broiler_sale.bulk_created",
        targetType: "DealerSale",
        targetId: createdSales[0].id,
        description: `Recorded ${createdSales.length} broiler sale${createdSales.length === 1 ? "" : "s"}`,
        businessType: "DEALER",
        businessId: dealer.id,
        metadata: {
          saleCount: createdSales.length,
          sourceFarmerId,
          totalAmount: Math.round(totalAmount * 100) / 100,
          totalPaid: Math.round(totalPaid * 100) / 100,
          saleIds: createdSales.map((s) => s.id),
          invoiceNumbers: createdSales.map((s) => s.invoiceNumber),
          ...(createdPurchase
            ? {
                purchaseId: createdPurchase.id,
                purchaseCost: createdPurchase.totalCost,
              }
            : {}),
        },
      });
    } catch (auditError: any) {
      console.error(
        "Bulk broiler sale audit failed (sales were saved):",
        { saleIds: createdSales.map((s) => s.id), error: auditError?.message },
      );
    }

    return res.status(201).json({
      success: true,
      data: { sales: createdSales, purchase: createdPurchase },
      message: `Saved ${createdSales.length} broiler ${createdSales.length === 1 ? "sale" : "sales"}`,
    });
  } catch (error: any) {
    // Prisma unique-constraint collision on (dealerId, invoiceNumber) when a
    // custom invoice collides with a pre-existing dealer sale.
    if (error?.code === "P2002") {
      const target = Array.isArray(error.meta?.target) ? error.meta.target.join(",") : "";
      if (target.includes("invoiceNumber")) {
        return res.status(409).json({
          success: false,
          code: "INVOICE_CONFLICT",
          message: "A custom invoice number collided with an existing dealer sale. Change the invoice number on the affected row and try again.",
        });
      }
    }
    if (error?.code === "P2034") {
      return res.status(409).json({
        success: false,
        code: "SERIALIZATION_FAILURE",
        message: "Another sale was being saved at the same time. Please try again.",
      });
    }
    console.error("Create bulk broiler sales error:", error);
    return res.status(400).json({ success: false, message: error.message || "Internal server error" });
  }
};

// ==================== CREATE STANDALONE BROILER PURCHASE ====================
// Record a purchase lot retroactively for a farmer the dealer has already
// sold against. Purely informational — same semantics as the inline
// `purchase` block on the bulk-sale endpoint, but decoupled so the dealer
// can enter it any time. Append-only: there is no edit or delete endpoint
// by design (see Phase 4 plan).
export const createStandaloneBroilerPurchase = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
      select: { id: true, ownerId: true },
    });
    if (!dealer || !dealer.ownerId) {
      return res.status(404).json({ success: false, message: "Dealer not found" });
    }

    const body = (req.body || {}) as any;
    const cashbookAccountId =
      typeof body.accountId === "string" && body.accountId.trim()
        ? body.accountId.trim()
        : undefined;
    const sourceFarmerId = typeof body.sourceFarmerId === "string" ? body.sourceFarmerId : "";
    if (!sourceFarmerId) {
      return res.status(400).json({
        success: false,
        message: "sourceFarmerId is required",
        errors: { sourceFarmerId: "Required" },
      });
    }

    // Scope the source-farmer lookup to this dealer's customers; prevents
    // cross-tenant leakage (same pattern as the bulk-sale controller).
    const sourceFarmer = await prisma.customer.findFirst({
      where: { id: sourceFarmerId, userId: userId as string, farmerId: null },
      select: { id: true, name: true },
    });
    if (!sourceFarmer) {
      return res.status(404).json({
        success: false,
        message: "Source farmer not found",
      });
    }

    const errors: string[] = [];
    const weightKg = Number(body.weightKg);
    const ratePerKg = Number(body.ratePerKg);
    const totalCost = Number(body.totalCost);
    if (!Number.isFinite(weightKg) || weightKg <= 0) errors.push("Weight must be greater than 0");
    if (!Number.isFinite(ratePerKg) || ratePerKg <= 0) errors.push("Rate must be greater than 0");
    if (!Number.isFinite(totalCost) || totalCost <= 0) errors.push("Total cost must be greater than 0");
    let broilerCount: number | null = null;
    if (body.broilerCount !== undefined && body.broilerCount !== null && body.broilerCount !== "") {
      const bc = Number(body.broilerCount);
      if (!Number.isSafeInteger(bc) || bc <= 0) {
        errors.push("Bird count must be a positive whole number");
      } else broilerCount = bc;
    }
    const notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim() : null;
    // Date defaults to today (dealer's "now"). Explicit date lets the dealer
    // backdate a purchase for record-keeping; the stored date is purely
    // informational. Lot membership is decided by `settlementId`, not by
    // date — so a backdated value does NOT change which lot this purchase
    // belongs to.
    const dateRaw = typeof body.date === "string" && body.date.trim() ? body.date.trim() : null;
    const date = dateRaw ? new Date(dateRaw) : new Date();
    if (Number.isNaN(date.getTime())) errors.push("Invalid date");

    if (errors.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Fix the highlighted fields",
        errors: { purchase: errors },
      });
    }

    // One transaction for create + audit: if the audit insert fails for any
    // reason, the purchase row is rolled back too. Without this, the client
    // sees 500, retries, and ends up with duplicate purchase rows.
    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.dealerBroilerPurchase.create({
        data: {
          dealerId: dealer.id,
          sourceFarmerId,
          weightKg: new Prisma.Decimal(weightKg),
          ratePerKg: new Prisma.Decimal(ratePerKg),
          totalCost: new Prisma.Decimal(totalCost),
          broilerCount,
          notes,
          date,
          accountId: cashbookAccountId ?? null,
        },
      });
      // Purchase is info-only: the dealer–source-farmer relationship is too
      // varied (upfront, partial, deferred, mediator) to auto-post. The dealer
      // controls cash movement via the settlement payout, where they manually
      // set margin + credit recovery.
      await writeBusinessAudit(
        req,
        {
          action: "dealer.broiler_purchase.created",
          targetType: "DealerBroilerPurchase",
          targetId: row.id,
          description: `Recorded broiler purchase lot from ${sourceFarmer.name}`,
          businessType: "DEALER",
          businessId: dealer.id,
          metadata: {
            sourceFarmerId,
            weightKg,
            ratePerKg,
            totalCost,
            broilerCount,
            date: date.toISOString(),
          },
        },
        tx,
      );
      return row;
    });

    return res.status(201).json({
      success: true,
      data: {
        purchase: {
          id: created.id,
          weightKg: Number(created.weightKg),
          ratePerKg: Number(created.ratePerKg),
          totalCost: Number(created.totalCost),
          broilerCount: created.broilerCount,
          date: created.date,
          notes: created.notes,
        },
      },
      message: "Purchase recorded",
    });
  } catch (error: any) {
    console.error("Create standalone broiler purchase error:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal server error",
    });
  }
};

// ==================== GET BROILER PURCHASES (per farmer) ====================
// Lists the dealer's broiler-purchase rows for ONE source farmer, scoped to
// the current lot (purchases recorded after the latest settlement). Used by
// the "manage purchases" popover on the settlement card so the dealer can
// see exactly which rows add up to the "Your purchase cost" aggregate.
export const getBroilerPurchasesForFarmer = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const sourceFarmerId = typeof req.query.sourceFarmerId === "string"
      ? req.query.sourceFarmerId
      : "";
    if (!sourceFarmerId) {
      return res.status(400).json({ success: false, message: "sourceFarmerId is required" });
    }

    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
      select: { id: true },
    });
    if (!dealer) {
      return res.status(404).json({ success: false, message: "Dealer not found" });
    }

    // Confirm the farmer belongs to this dealer's customers before returning
    // anything — same cross-tenant guard as the standalone create endpoint.
    const farmer = await prisma.customer.findFirst({
      where: { id: sourceFarmerId, userId: userId as string, farmerId: null },
      select: { id: true },
    });
    if (!farmer) {
      return res.status(404).json({ success: false, message: "Source farmer not found" });
    }

    const purchases = await prisma.dealerBroilerPurchase.findMany({
      where: {
        dealerId: dealer.id,
        sourceFarmerId,
        settlementId: null,
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        weightKg: true,
        ratePerKg: true,
        totalCost: true,
        broilerCount: true,
        date: true,
        notes: true,
        createdAt: true,
      },
    });

    return res.status(200).json({
      success: true,
      data: purchases.map((p) => ({
        id: p.id,
        weightKg: Number(p.weightKg),
        ratePerKg: Number(p.ratePerKg),
        totalCost: Number(p.totalCost),
        broilerCount: p.broilerCount,
        date: p.date,
        notes: p.notes,
        createdAt: p.createdAt,
      })),
    });
  } catch (error: any) {
    console.error("Get broiler purchases for farmer error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

// ==================== DELETE BROILER PURCHASE ====================
// Single-row delete. Scoped to the dealer so cross-tenant delete is
// impossible; refuses to touch a row whose `settlementId` is set, because
// that would quietly change a historical lot total. The dealer can still
// restate via a correcting entry (or reverse the settlement first).
export const deleteBroilerPurchase = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ success: false, message: "Purchase id is required" });
    }

    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
      select: { id: true, ownerId: true },
    });
    if (!dealer || !dealer.ownerId) {
      return res.status(404).json({ success: false, message: "Dealer not found" });
    }

    const purchase = await prisma.dealerBroilerPurchase.findFirst({
      where: { id, dealerId: dealer.id },
      select: {
        id: true,
        sourceFarmerId: true,
        totalCost: true,
        settlementId: true,
      },
    });
    if (!purchase) {
      // 404 instead of 403 so we don't confirm existence across tenants.
      return res.status(404).json({ success: false, message: "Purchase not found" });
    }

    // Lot identity = settlementId. A row that already belongs to a past
    // settlement is historical; deleting it would silently shift the
    // margin on a lot the dealer already closed. Reverse the settlement
    // first or record a correcting entry.
    if (purchase.settlementId !== null) {
      return res.status(409).json({
        success: false,
        code: "PURCHASE_LOCKED_BY_SETTLEMENT",
        message:
          "This purchase belongs to a settled lot and cannot be deleted. Reverse the settlement first, or record a correcting entry.",
      });
    }

    // Atomic delete + audit. The pre-check above is not enough on its own —
    // a concurrent `settleBroilerSales` could stamp this row's
    // `settlementId` between the read and the delete. Guard the delete
    // itself by re-asserting `settlementId: null` via `deleteMany` + count
    // check, inside the same transaction as the audit.
    const outcome = await prisma.$transaction(async (tx) => {
      const result = await tx.dealerBroilerPurchase.deleteMany({
        where: { id, dealerId: dealer.id, settlementId: null },
      });
      if (result.count !== 1) {
        // A settle landed between the pre-check and this delete, so the
        // row we were about to remove is now part of a historical lot.
        return "RACE_SETTLED" as const;
      }
      await writeBusinessAudit(
        req,
        {
          action: "dealer.broiler_purchase.deleted",
          targetType: "DealerBroilerPurchase",
          targetId: id,
          description: "Deleted a broiler purchase lot",
          businessType: "DEALER",
          businessId: dealer.id,
          metadata: {
            sourceFarmerId: purchase.sourceFarmerId,
            totalCost: Number(purchase.totalCost),
          },
        },
        tx,
      );
      return "OK" as const;
    });

    if (outcome === "RACE_SETTLED") {
      return res.status(409).json({
        success: false,
        code: "PURCHASE_LOCKED_BY_SETTLEMENT",
        message:
          "This purchase was just attached to a settlement and cannot be deleted. Refresh and try again.",
      });
    }

    return res.status(200).json({ success: true, message: "Purchase deleted" });
  } catch (error: any) {
    console.error("Delete broiler purchase error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

// ==================== GET DEALER SALES ====================
export const getDealerSales = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const {
      page = 1,
      limit = 10,
      search,
      isPaid,
      customerId,
      isChickenSale,
      sourceFarmerId,
      startDate,
      endDate,
    } = req.query;

    // Get the dealer record
    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
    });

    if (!dealer) {
      return res.status(404).json({ message: "Dealer not found" });
    }

    const skip = (Number(page) - 1) * Number(limit);

    // Build where clause
    const where: any = {
      dealerId: dealer.id,
      farmerId: null,
      accountId: null,
    };

    if (search) {
      where.OR = [
        { invoiceNumber: { contains: search as string, mode: "insensitive" } },
        { notes: { contains: search as string, mode: "insensitive" } },
      ];
    }

    // For manual customers, dueAmount is frozen at sale creation (initial payment only).
    // This filter reflects whether the sale was fully paid at the time of sale.
    if (isPaid === "true") {
      where.dueAmount = null;
    } else if (isPaid === "false") {
      where.dueAmount = { not: null };
    }

    if (customerId) {
      where.customerId = customerId;
    }

    if (isChickenSale === "true") {
      where.isChickenSale = true;
    } else if (isChickenSale === "false") {
      where.isChickenSale = false;
    }

    if (sourceFarmerId) {
      where.sourceFarmerId = sourceFarmerId;
    }

    // Dates are full Nepal days (UTC+5:45), the same rule as statistics and analytics.
    if (startDate || endDate) {
      let gte: Date | null;
      let lte: Date | null;
      try {
        gte = parseNepalBoundary(startDate, "start");
        lte = parseNepalBoundary(endDate, "end");
      } catch {
        return res.status(400).json({ message: "Invalid startDate or endDate" });
      }
      where.date = {};
      if (gte) where.date.gte = gte;
      if (lte) where.date.lte = lte;
    }

    const [sales, total] = await Promise.all([
      prisma.dealerSale.findMany({
        where,
        skip,
        take: Number(limit),
        orderBy: { date: "desc" },
        include: {
          customer: true,
          sourceFarmer: true,
          manualCompany: true,
          discount: true,
          items: {
            include: {
              product: true,
            },
          },
          payments: true,
        },
      }),
      prisma.dealerSale.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: sales,
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        totalPages: Math.ceil(total / Number(limit)),
      },
    });
  } catch (error: any) {
    console.error("Get dealer sales error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== GET DEALER SALE BY ID ====================
export const getDealerSaleById = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const { id } = req.params;

    // Get the dealer record
    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
    });

    if (!dealer) {
      return res.status(404).json({ message: "Dealer not found" });
    }

    const sale = await prisma.dealerSale.findFirst({
      where: {
        id,
        dealerId: dealer.id,
        farmerId: null,
        accountId: null,
      },
      include: {
        customer: true,
        sourceFarmer: true,
        manualCompany: true,
        discount: true,
        items: {
          include: {
            product: true,
          },
        },
        payments: {
          orderBy: { date: "desc" },
        },
        ledgerEntries: {
          orderBy: { date: "desc" },
        },
      },
    });

    if (!sale) {
      return res.status(404).json({ message: "Sale not found" });
    }

    return res.status(200).json({
      success: true,
      data: sale,
    });
  } catch (error: any) {
    console.error("Get dealer sale by ID error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== ADD SALE PAYMENT ====================
export const addSalePayment = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const { id } = req.params;
    const { amount, date, description, paymentMethod } = req.body;

    // Validation
    if (!amount || amount <= 0) {
      return res.status(400).json({
        message: "Valid amount is required",
      });
    }

    // Get the dealer record
    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
    });

    if (!dealer) {
      return res.status(404).json({ message: "Dealer not found" });
    }

    // Sale-level payments are no longer part of the manual flow.
    const sale = await prisma.dealerSale.findFirst({
      where: {
        id,
        dealerId: dealer.id,
      },
      select: { id: true },
    });

    if (!sale) {
      return res.status(404).json({ message: "Sale not found" });
    }

    return res.status(410).json({
      success: false,
      message:
        "Bill-wise sale payments have been removed. Use the normal customer ledger payment flow instead.",
      route: req.originalUrl,
    });
  } catch (error: any) {
    console.error("Add sale payment error:", error);
    return res.status(400).json({ message: error.message || "Internal server error" });
  }
};

// ==================== SEARCH COMPANIES ====================
export const searchCompanies = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { search } = req.query;

    if (!search || (search as string).length < 2) {
      return res.status(200).json({
        success: true,
        data: [],
      });
    }

    // Search companies by name
    const companies = await prisma.company.findMany({
      where: {
        OR: [
          { name: { contains: search as string, mode: "insensitive" } },
        ],
      },
      select: {
        id: true,
        name: true,
        owner: {
          select: {
            id: true,
            name: true,
            phone: true,
          },
        },
      },
      take: 20,
      orderBy: { name: "asc" },
    });

    return res.status(200).json({
      success: true,
      data: companies,
    });
  } catch (error: any) {
    console.error("Search companies error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== SEARCH CUSTOMERS ====================
export const searchCustomers = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const { search } = req.query;

    if (!search) {
      return res.status(400).json({
        message: "Search query is required",
      });
    }

    // Search manual customers only.
    const customers = await prisma.customer.findMany({
      where: {
        userId,
        farmerId: null,
        OR: [
          { name: { contains: search as string, mode: "insensitive" } },
          { phone: { contains: search as string, mode: "insensitive" } },
        ],
      },
      select: {
        id: true,
        name: true,
        phone: true,
        category: true,
        address: true,
        balance: true,
      },
      take: 10,
    });

    return res.status(200).json({
      success: true,
      data: customers,
    });
  } catch (error: any) {
    console.error("Search customers error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== GET DEALER CUSTOMERS ====================
export const getDealerCustomers = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const { search, page = 1, limit = 10, archived, owing } = req.query;
    // owing=true: only customers who owe money, biggest balance first (Analytics).
    const owingOnly = owing === "true";

    const skip = (Number(page) - 1) * Number(limit);

    const where: any = {
      userId: userId as string,
      farmerId: null,
    };

    if (search) {
      where.OR = [
        { name: { contains: search as string, mode: "insensitive" } },
        { phone: { contains: search as string, mode: "insensitive" } },
        { address: { contains: search as string, mode: "insensitive" } },
      ];
    }

    const archivedStr =
      typeof archived === "string"
        ? archived
        : Array.isArray(archived)
          ? archived[0]
          : undefined;
    const archivedBool = archivedStr === "true" || archivedStr === "1";

    // Default behavior: Active tab
    if (archivedBool) {
      where.archivedAt = { not: null };
    } else {
      where.archivedAt = null;
    }

    if (owingOnly) {
      where.balance = { gt: 0 };
    }

    const [customers, total] = await Promise.all([
      prisma.customer.findMany({
        where,
        skip,
        take: Number(limit),
        orderBy: owingOnly
          ? [{ balance: "desc" }, { createdAt: "desc" }]
          : { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          phone: true,
          address: true,
          category: true,
          source: true,
          farmerId: true,
          balance: true,
          archivedAt: true,
          createdAt: true,
        },
      }),
      prisma.customer.count({ where }),
    ]);

    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId as string },
      select: { id: true },
    });
    const dealerId = dealer?.id;
    const customerIds = customers.map((c) => c.id);

    const openingTransactions = customerIds.length
      ? await prisma.customerTransaction.findMany({
          where: {
            customerId: { in: customerIds },
            type: TransactionType.OPENING_BALANCE,
          },
          orderBy: [{ date: "desc" }, { createdAt: "desc" }],
          select: { customerId: true, amount: true },
        }).catch((error) => {
          console.warn("Could not load customer opening balances for list:", error);
          return [];
        })
      : [];
    const openingBalanceByCustomerId = new Map<string, number>();
    for (const transaction of openingTransactions) {
      if (!openingBalanceByCustomerId.has(transaction.customerId)) {
        const amount = Number(transaction.amount);
        openingBalanceByCustomerId.set(
          transaction.customerId,
          Number.isFinite(amount) ? amount : 0,
        );
      }
    }

    let dealerSalesByCustomerId = new Map<string, number>();
    let paymentReceivedByCustomerId = new Map<string, number>();
    let purchasesByCustomerId = new Map<string, number>();

    if (dealerId && customerIds.length > 0) {
      const dealerSalesGrouped = await prisma.dealerSale.groupBy({
        by: ["customerId", "sourceFarmerId"],
        where: {
          dealerId,
          OR: [
            { customerId: { in: customerIds } },
            { sourceFarmerId: { in: customerIds } },
          ],
        },
        _count: { _all: true },
      });

      dealerSalesGrouped.forEach((r: any) => {
        if (r.customerId) dealerSalesByCustomerId.set(r.customerId, r._count._all);
        if (r.sourceFarmerId) dealerSalesByCustomerId.set(r.sourceFarmerId, r._count._all);
      });

      const paymentsGrouped = await prisma.dealerLedgerEntry.groupBy({
        by: ["partyId"],
        where: {
          dealerId,
          partyType: "CUSTOMER",
          partyId: { in: customerIds },
          type: "PAYMENT_RECEIVED",
        },
        _count: { _all: true },
      });

      paymentsGrouped.forEach((r: any) => {
        if (r.partyId) paymentReceivedByCustomerId.set(r.partyId, r._count._all);
      });

      // Broiler purchases also point at customers (as sourceFarmer). Must be
      // counted here or the frontend list shows the customer as deletable
      // when it isn't.
      const purchasesGrouped = await prisma.dealerBroilerPurchase.groupBy({
        by: ["sourceFarmerId"],
        where: { dealerId, sourceFarmerId: { in: customerIds } },
        _count: { _all: true },
      });
      purchasesGrouped.forEach((r: any) => {
        if (r.sourceFarmerId) purchasesByCustomerId.set(r.sourceFarmerId, r._count._all);
      });
    }

    const enrichedCustomers = customers.map((c: any) => {
      const hasDealerSales = (dealerSalesByCustomerId.get(c.id) || 0) > 0;
      const hasPayments = (paymentReceivedByCustomerId.get(c.id) || 0) > 0;
      const hasPurchases = (purchasesByCustomerId.get(c.id) || 0) > 0;

      return {
        ...c,
        openingBalance: openingBalanceByCustomerId.get(c.id) ?? 0,
        hasDealerSales,
        hasPayments,
        hasPurchases,
      };
    });

    return res.status(200).json({
      success: true,
      data: enrichedCustomers,
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        totalPages: Math.ceil(total / Number(limit)),
      },
    });
  } catch (error: any) {
    console.error("Get dealer customers error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== ARCHIVE / UNARCHIVE DEALER CUSTOMERS ====================
export const archiveDealerCustomer = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const { id } = req.params;

    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
      select: { id: true },
    });
    if (!dealer) return res.status(404).json({ message: "Dealer not found" });

    const customer = await prisma.customer.findFirst({
      where: { id, userId, farmerId: null },
      select: { id: true, balance: true },
    });
    if (!customer) return res.status(404).json({ message: "Customer not found" });

    const hasDealerSales = await prisma.dealerSale.count({
      where: {
        dealerId: dealer.id,
        OR: [{ customerId: id }, { sourceFarmerId: id }],
      },
    });

    const ledgerPayments = await prisma.dealerLedgerEntry.count({
      where: {
        dealerId: dealer.id,
        partyType: "CUSTOMER",
        partyId: id,
        type: "PAYMENT_RECEIVED",
      },
    });

    // Must mirror the delete-side deletability check — otherwise a customer
    // that is NOT deletable (because they have purchase rows) could be
    // wrongly refused archival here with "Customer is deletable".
    const hasPurchases = await prisma.dealerBroilerPurchase.count({
      where: { dealerId: dealer.id, sourceFarmerId: id },
    });

    const hasPayments = ledgerPayments > 0;

    const deletable =
      Number(customer.balance) === 0 &&
      hasDealerSales === 0 &&
      !hasPayments &&
      hasPurchases === 0;

    if (deletable) {
      return res.status(400).json({
        message: "Customer is deletable. Archive is not allowed.",
      });
    }

    const updated = await prisma.customer.updateMany({
      where: { id, userId },
      data: {
        archivedAt: new Date(),
        archivedById: userId,
      },
    });

    if (updated.count !== 1) {
      return res.status(404).json({ message: "Customer not found" });
    }

    return res.status(200).json({ success: true, data: updated });
  } catch (error: any) {
    console.error("Archive customer error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

export const unarchiveDealerCustomer = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const { id } = req.params;

    const customer = await prisma.customer.findFirst({
      where: { id, userId, farmerId: null },
      select: { id: true, archivedAt: true },
    });
    if (!customer) return res.status(404).json({ message: "Customer not found" });

    if (!customer.archivedAt) {
      return res.status(400).json({ message: "Customer is not archived" });
    }

    const updated = await prisma.customer.updateMany({
      where: { id, userId },
      data: {
        archivedAt: null,
        archivedById: null,
      },
    });

    if (updated.count !== 1) {
      return res.status(404).json({ message: "Customer not found" });
    }

    return res.status(200).json({ success: true, data: updated });
  } catch (error: any) {
    console.error("Unarchive customer error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== DELETE DEALER CUSTOMER (NON-CONNECTED ONLY) ====================
export const deleteDealerCustomer = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const { id } = req.params;

    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
      select: { id: true },
    });
    if (!dealer) return res.status(404).json({ message: "Dealer not found" });

    const customer = await prisma.customer.findFirst({
      where: { id, userId, farmerId: null },
      select: { id: true, balance: true },
    });
    if (!customer) return res.status(404).json({ message: "Customer not found" });

    const hasDealerSales = await prisma.dealerSale.count({
      where: {
        dealerId: dealer.id,
        OR: [{ customerId: id }, { sourceFarmerId: id }],
      },
    });

    const ledgerPayments = await prisma.dealerLedgerEntry.count({
      where: {
        dealerId: dealer.id,
        partyType: "CUSTOMER",
        partyId: id,
        type: "PAYMENT_RECEIVED",
      },
    });

    // Broiler purchases also point at this customer via `sourceFarmer`
    // (onDelete: Restrict). Letting the delete proceed would surface as a
    // cryptic 500 from the DB constraint.
    const hasPurchases = await prisma.dealerBroilerPurchase.count({
      where: { dealerId: dealer.id, sourceFarmerId: id },
    });

    const hasPayments = ledgerPayments > 0;

    const deletable =
      Number(customer.balance) === 0 &&
      hasDealerSales === 0 &&
      !hasPayments &&
      hasPurchases === 0;

    if (!deletable) {
      return res.status(400).json({
        message:
          "Customer has sales/purchases/payments/opening balance. Archive instead of delete.",
      });
    }

    const deleted = await prisma.customer.deleteMany({ where: { id, userId } });
    if (deleted.count !== 1) {
      return res.status(404).json({ message: "Customer not found" });
    }
    return res.status(200).json({ success: true, message: "Customer deleted" });
  } catch (error: any) {
    console.error("Delete dealer customer error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== CREATE CUSTOMER ON-THE-FLY ====================
export const createCustomer = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const { name, phone, address, category, openingBalance, openingBalanceDate } = req.body;
    const normalizedName = typeof name === "string" ? name.trim() : "";
    const normalizedPhone = typeof phone === "string" ? phone.trim() : "";

    // Validation
    if (!normalizedName) {
      return res.status(400).json({
        message: "Name is required",
      });
    }

    // Check if customer already exists
    const existingCustomer = await prisma.customer.findUnique({
      where: {
        userId_name: {
          userId: userId as string,
          name: normalizedName,
        },
      },
    });

    if (existingCustomer) {
      return res.status(400).json({
        message: "Customer with this name already exists",
      });
    }

    const ob = openingBalance === undefined || openingBalance === null ? 0 : Number(openingBalance);
    if (Number.isNaN(ob)) {
      return res.status(400).json({ message: "Opening balance must be a valid number" });
    }
    // Opening balance is a BEFORE-the-app figure, so callers can specify the
    // historical date they want it dated to. Falls back to now() when absent,
    // matching the previous behaviour for UI callers that don't send one.
    let openingTxnDate: Date = new Date();
    if (openingBalanceDate !== undefined && openingBalanceDate !== null && openingBalanceDate !== "") {
      const parsed = new Date(openingBalanceDate);
      if (Number.isNaN(parsed.getTime())) {
        return res.status(400).json({ message: "openingBalanceDate must be a valid ISO date" });
      }
      if (parsed.getTime() > Date.now() + 60 * 1000) {
        return res.status(400).json({ message: "openingBalanceDate cannot be in the future" });
      }
      openingTxnDate = parsed;
    }

    // Create customer (and opening balance transaction if provided)
    const customer = await prisma.$transaction(async (tx) => {
      const created = await tx.customer.create({
        data: {
          name: normalizedName,
          phone: normalizedPhone || null,
          address: address ? String(address).trim() : null,
          category: category ? String(category).trim() : null,
          userId: userId as string,
          balance: ob,
        },
      });

      if (ob !== 0) {
        await tx.customerTransaction.create({
          data: {
            type: "OPENING_BALANCE",
            amount: ob,
            date: openingTxnDate,
            description: "Opening balance",
            customerId: created.id,
          },
        });
      }

      return created;
    });

    return res.status(201).json({
      success: true,
      data: customer,
      message: "Customer created successfully",
    });
  } catch (error: any) {
    console.error("Create customer error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== GET DEALER CUSTOMER BY ID ====================
// Loads one dealer-owned customer plus their opening-balance history. Response
// shape mirrors the farmer-side handler so both module UIs stay interchangeable.
export const getDealerCustomerById = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { id } = req.params;
    const currentUserId = req.userId;

    const customer = await prisma.customer.findFirst({
      where: {
        id,
        userId: currentUserId,
      },
      include: {
        sales: {
          select: {
            id: true,
            amount: true,
            date: true,
            isCredit: true,
            paidAmount: true,
            dueAmount: true,
          },
          orderBy: { date: "desc" },
        },
        transactions: {
          orderBy: { date: "desc" },
          take: 50,
        },
      },
    });

    if (!customer) {
      return res.status(404).json({ message: "Customer not found" });
    }

    const latestOpeningPromise = prisma.customerTransaction
      .findFirst({
        where: { customerId: id, type: TransactionType.OPENING_BALANCE },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        select: { amount: true, date: true, description: true, reference: true },
      })
      .catch((error) => {
        console.warn("Could not load dealer customer opening balance:", error);
        return null;
      });

    const openingBalanceHistoryPromise = prisma.customerTransaction
      .findMany({
        where: { customerId: id, type: TransactionType.OPENING_BALANCE },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        select: { id: true, amount: true, date: true, description: true, reference: true },
      })
      .catch((error) => {
        console.warn("Could not load dealer customer opening balance history:", error);
        return [] as Array<{
          id: string;
          amount: Prisma.Decimal;
          date: Date;
          description: string | null;
          reference: string | null;
        }>;
      });

    const [latestOpening, openingBalanceHistory] = await Promise.all([
      latestOpeningPromise,
      openingBalanceHistoryPromise,
    ]);

    return res.json({
      success: true,
      data: {
        ...customer,
        openingBalance: latestOpening
          ? {
              amount: Number(latestOpening.amount),
              date: latestOpening.date,
              notes: latestOpening.description ?? null,
              reference: latestOpening.reference ?? null,
            }
          : { amount: 0, date: null, notes: null, reference: null },
        openingBalanceHistory: openingBalanceHistory.map((t) => ({
          id: t.id,
          amount: Number(t.amount),
          date: t.date,
          notes: t.description ?? null,
          reference: t.reference ?? null,
        })),
      },
    });
  } catch (error) {
    console.error("Get dealer customer by ID error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== UPDATE DEALER CUSTOMER ====================
export const updateDealerCustomer = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { id } = req.params;
    const currentUserId = req.userId;
    const { name, phone, category, address } = req.body;
    const normalizedName =
      typeof name === "string" ? name.trim() : undefined;
    const normalizedPhone =
      typeof phone === "string"
        ? phone.trim() === ""
          ? null
          : phone.trim()
        : phone === null
          ? null
          : undefined;

    if (normalizedName === "") {
      return res.status(400).json({
        message: "Customer name is required",
      });
    }

    const existingCustomer = await prisma.customer.findFirst({
      where: { id, userId: currentUserId },
    });

    if (!existingCustomer) {
      return res.status(404).json({ message: "Customer not found" });
    }

    if (normalizedName !== undefined || normalizedPhone !== undefined) {
      const conflictCustomer = await prisma.customer.findFirst({
        where: {
          id: { not: id },
          userId: currentUserId,
          OR: [
            ...(normalizedName ? [{ name: normalizedName }] : []),
            ...(normalizedPhone ? [{ phone: normalizedPhone }] : []),
          ],
        },
      });

      if (conflictCustomer) {
        return res.status(400).json({
          message: "Customer with this name or phone already exists",
        });
      }
    }

    const updatedCustomer = await prisma.customer.update({
      where: { id },
      data: {
        ...(normalizedName !== undefined && { name: normalizedName }),
        ...(normalizedPhone !== undefined && { phone: normalizedPhone }),
        ...(category !== undefined && { category }),
        ...(address !== undefined && { address }),
      },
    });

    return res.json({
      success: true,
      data: updatedCustomer,
      message: "Customer updated successfully",
    });
  } catch (error) {
    console.error("Update dealer customer error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== SET DEALER CUSTOMER OPENING BALANCE ====================
// Appends a new OPENING_BALANCE transaction (history preserved) and adjusts the
// customer balance by the delta between the new and most-recent opening value.
export const setDealerCustomerOpeningBalance = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { id } = req.params;
    const currentUserId = req.userId;
    const { openingBalance, notes, date } = req.body;

    const nextOpening = Number(openingBalance);
    if (
      openingBalance === undefined ||
      openingBalance === null ||
      Number.isNaN(nextOpening)
    ) {
      return res
        .status(400)
        .json({ message: "openingBalance (number) is required" });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findFirst({
        where: { id, userId: currentUserId },
        select: { id: true, balance: true },
      });
      if (!customer) throw new Error("Customer not found");

      const latest = await tx.customerTransaction.findFirst({
        where: { customerId: id, type: TransactionType.OPENING_BALANCE },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        select: { amount: true },
      });
      const prevOpening = latest ? Number(latest.amount) : 0;
      const delta = nextOpening - prevOpening;

      await tx.customerTransaction.create({
        data: {
          type: TransactionType.OPENING_BALANCE,
          amount: nextOpening,
          date: date ? new Date(date) : new Date(),
          description: notes ? String(notes).trim() || null : "Opening balance",
          customerId: id,
        },
      });
      return tx.customer.update({
        where: { id },
        data: { balance: Number(customer.balance) + delta },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    return res.status(200).json({
      success: true,
      data: { id: updated.id, balance: Number(updated.balance) },
      message: "Opening balance updated",
    });
  } catch (error: any) {
    if (error?.code === "P2034") {
      return res.status(409).json({
        message: "Another opening balance was being saved at the same time. Please try again.",
      });
    }
    if (error?.message === "Customer not found") {
      return res.status(404).json({ message: "Customer not found" });
    }
    console.error("Set dealer customer opening balance error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== GET SALES VS COLLECTED (HOME GRAPH) ====================
export const getSalesTrend = async (req: Request, res: Response): Promise<any> => {
  try {
    const range = parseDealerSaleDateRange(req.query.startDate, req.query.endDate);
    if (!range.ok) {
      return res.status(400).json({ message: range.message });
    }

    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: req.userId },
      select: { id: true },
    });
    if (!dealer) {
      return res.status(404).json({ message: "Dealer not found" });
    }

    const days = await getDealerSalesTrend(dealer.id, range.range);
    return res.status(200).json({ success: true, data: days });
  } catch (error: any) {
    console.error("Get sales trend error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== GET SALES STATISTICS ====================
export const getSalesStatistics = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const { startDate, endDate } = req.query;

    // Get the dealer record
    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
    });

    if (!dealer) {
      return res.status(404).json({ message: "Dealer not found" });
    }

    const where: any = {
      dealerId: dealer.id,
      farmerId: null,
      accountId: null,
      isChickenSale: false,
    };

    const statsRange = parseDealerSaleDateRange(startDate, endDate);
    if (!statsRange.ok) {
      return res.status(400).json({ message: statsRange.message });
    }
    if (statsRange.range) {
      where.date = {
        gte: statsRange.range.gte,
        lte: statsRange.range.lte,
      };
    }

    // Get totals
    const sales = await prisma.dealerSale.findMany({
      where,
    });

    const totalSales = sales.length;
    const supplierSettlementSales = sales.filter((sale) => sale.isSupplierSettlementSale);
    const regularSales = sales.filter((sale) => !sale.isSupplierSettlementSale);
    const productSaleRevenue = sales.reduce((sum, sale) => sum + Number(sale.totalAmount), 0);
    // Supplier settlements are product sales and are also reported separately
    // below so they remain identifiable in analytics.
    const totalRevenue = productSaleRevenue;
    // paidAmount/dueAmount on DealerSale reflect only the initial payment at sale time
    const totalPaidAtSale = regularSales.reduce((sum, sale) => sum + Number(sale.paidAmount), 0);
    const totalDue = regularSales.reduce(
      (sum, sale) => sum + Math.max(0, Number(sale.totalAmount) - Number(sale.paidAmount)),
      0
    );
    const creditSales = regularSales.filter((sale) => Number(sale.paidAmount) < Number(sale.totalAmount)).length;

    // Get top customers
    const topCustomers = await prisma.dealerSale.groupBy({
      by: ["customerId"],
      where: {
        ...where,
        customerId: { not: null },
      },
      _sum: {
        totalAmount: true,
      },
      _count: true,
      orderBy: {
        _sum: {
          totalAmount: "desc",
        },
      },
      take: 5,
    });

    // Get customer details
    const topCustomersWithDetails = await Promise.all(
      topCustomers.map(async (tc) => {
        const customer = await prisma.customer.findUnique({
          where: { id: tc.customerId! },
        });
        return {
          customer,
          totalAmount: tc._sum.totalAmount,
          totalSales: tc._count,
        };
      })
    );

    return res.status(200).json({
      success: true,
      data: {
        totalSales,
        totalRevenue,
        totalPaid: totalPaidAtSale,
        totalDue,
        creditSales,
        supplierSettlementSales: supplierSettlementSales.length,
        supplierSettlementRevenue: supplierSettlementSales.reduce(
          (sum, sale) => sum + Number(sale.totalAmount),
          0
        ),
        topCustomers: topCustomersWithDetails,
      },
    });
  } catch (error: any) {
    console.error("Get sales statistics error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== BROILER SETTLEMENT HISTORY ====================
export const getBroilerSaleSettlements = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId as string;
    const { sourceFarmerId } = req.query;

    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
      select: { id: true },
    });
    if (!dealer) {
      return res.status(404).json({ message: "Dealer not found" });
    }

    const settlements = await prisma.broilerSaleSettlement.findMany({
      where: {
        dealerId: dealer.id,
        ...(typeof sourceFarmerId === "string" && sourceFarmerId
          ? { farmerId: sourceFarmerId }
          : {}),
      },
      include: {
        farmer: { select: { id: true, name: true, phone: true } },
        sales: { select: { id: true } },
      },
      orderBy: [{ date: "desc" }, { settledAt: "desc" }],
      take: 50,
    });

    return res.status(200).json({
      success: true,
      data: settlements.map((settlement) => ({
        id: settlement.id,
        farmer: settlement.farmer,
        saleCount: settlement.sales.length,
        totalProceeds: Number(settlement.totalProceeds),
        marginAmount: Number(settlement.marginAmount),
        creditRecovered: Number(settlement.creditRecovered),
        farmerPayout: Number(settlement.farmerPayout),
        paymentMethod: settlement.paymentMethod,
        date: settlement.date,
        notes: settlement.notes,
        reference: settlement.reference,
      })),
    });
  } catch (error: any) {
    console.error("Get Broiler settlements error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== BROILER SALE SETTLEMENT ====================
export const settleBroilerSales = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId as string;
    const {
      sourceFarmerId,
      marginAmount,
      paymentMethod = "CASH",
      date,
      notes,
      reference,
      receiptImageUrl,
    } = req.body;
    const margin = Number(marginAmount);

    if (!sourceFarmerId) {
      return res.status(400).json({ message: "Source farmer is required" });
    }
    if (!Number.isFinite(margin) || margin < 0) {
      return res.status(400).json({ message: "Margin must be a non-negative number" });
    }

    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
      select: { id: true, ownerId: true },
    });
    if (!dealer || !dealer.ownerId) {
      return res.status(404).json({ message: "Dealer not found" });
    }
    const dealerOwnerId = dealer.ownerId;
    const cashbookAccountId =
      typeof req.body?.accountId === "string" && req.body.accountId.trim()
        ? req.body.accountId.trim()
        : undefined;
    const recordedById =
      req.actorType === "STAFF" ? req.staffUserId ?? userId : userId;

    const settlement = await prisma.$transaction(async (tx) => {
      const farmer = await tx.customer.findFirst({
        where: { id: sourceFarmerId, userId, farmerId: null },
        select: { id: true, name: true, balance: true },
      });
      if (!farmer) throw new Error("Source farmer not found");

      const unsettledSales = await tx.dealerSale.findMany({
        where: {
          dealerId: dealer.id,
          farmerId: null,
          accountId: null,
          isChickenSale: true,
          sourceFarmerId: farmer.id,
          settlementId: null,
        },
        select: { id: true, totalAmount: true },
      });
      if (unsettledSales.length === 0) {
        throw new Error("No unsettled Broiler sales found for this farmer");
      }

      const totalProceeds = unsettledSales.reduce(
        (sum, sale) => sum + Number(sale.totalAmount),
        0
      );
      if (margin > totalProceeds) {
        throw new Error("Margin cannot exceed unsettled Broiler proceeds");
      }

      const availableProceeds = totalProceeds - margin;
      const currentFarmerDue = Math.max(Number(farmer.balance), 0);
      const creditRecovered = Math.min(currentFarmerDue, availableProceeds);
      const farmerPayout = availableProceeds - creditRecovered;
      const settlementDate = date ? new Date(date) : new Date();
      if (Number.isNaN(settlementDate.getTime())) {
        throw new Error("Settlement date is invalid");
      }

      // Payment Method dropdown was removed from the UI; derive from the
      // picked account so the settlement row keeps a sensible method label.
      let settlementMethod = paymentMethod;
      if (cashbookAccountId) {
        const pickedAccount = await tx.cashAccount.findUnique({
          where: { id: cashbookAccountId },
          select: { type: true },
        });
        settlementMethod = derivePaymentMethodFromAccountType(pickedAccount?.type);
      }

      const created = await tx.broilerSaleSettlement.create({
        data: {
          dealerId: dealer.id,
          farmerId: farmer.id,
          totalProceeds: new Prisma.Decimal(totalProceeds),
          marginAmount: new Prisma.Decimal(margin),
          creditRecovered: new Prisma.Decimal(creditRecovered),
          farmerPayout: new Prisma.Decimal(farmerPayout),
          paymentMethod: settlementMethod,
          date: settlementDate,
          notes: notes?.trim() || null,
          reference: reference?.trim() || null,
          receiptUrl: receiptImageUrl || null,
          accountId: cashbookAccountId ?? null,
        },
      });

      const linkedSales = await tx.dealerSale.updateMany({
        where: { id: { in: unsettledSales.map((sale) => sale.id) }, settlementId: null },
        data: { settlementId: created.id },
      });
      if (linkedSales.count !== unsettledSales.length) {
        throw new Error("One or more Broiler sales were already settled. Please refresh and try again.");
      }

      // Close the lot for purchases too. A "lot" is defined by settlement
      // actions, not dates: every unsettled purchase for this (dealer,
      // farmer) pair at this moment belongs to the lot being settled.
      // Reversing the settlement will null these back out below.
      await tx.dealerBroilerPurchase.updateMany({
        where: {
          dealerId: dealer.id,
          sourceFarmerId: farmer.id,
          settlementId: null,
        },
        data: { settlementId: created.id },
      });

      // Always use a server-generated key for the ledger lookup. The user's
      // own `reference` lives on `settlement.reference` for display only.
      // Reusing it as the ledger key would let any unrelated DealerLedgerEntry
      // (payment, adjustment) that happens to carry the same user text be
      // deleted when this settlement is reversed. Full cuid, not sliced, so
      // the key is globally unique.
      const settlementReference = `BROILER-SETTLEMENT-${created.id}`;
      if (creditRecovered > 0) {
        await DealerService.recordAccountPayment(tx, {
          customerId: farmer.id,
          dealerId: dealer.id,
          amount: creditRecovered,
          date: settlementDate,
          direction: "RECEIVED",
          affectsCustomerBalance: true,
          paymentMethod,
          receiptUrl: receiptImageUrl,
          reference: settlementReference,
          description: `Broiler settlement credit recovery from ${farmer.name}`,
        });
      }
      if (farmerPayout > 0) {
        await DealerService.recordAccountPayment(tx, {
          customerId: farmer.id,
          dealerId: dealer.id,
          amount: farmerPayout,
          date: settlementDate,
          direction: "MADE",
          affectsCustomerBalance: false,
          paymentMethod,
          receiptUrl: receiptImageUrl,
          reference: settlementReference,
          description: `Broiler settlement payout to ${farmer.name}`,
        });
      }
      if (margin > 0) {
        const lastLedgerEntry = await tx.dealerLedgerEntry.findFirst({
          where: { dealerId: dealer.id },
          orderBy: { createdAt: "desc" },
        });
        await tx.dealerLedgerEntry.create({
          data: {
            type: "BROILER_SALE_MARGIN",
            amount: new Prisma.Decimal(margin),
            balance: new Prisma.Decimal(lastLedgerEntry ? Number(lastLedgerEntry.balance) : 0),
            date: settlementDate,
            description: `Broiler settlement margin from ${farmer.name}`,
            reference: settlementReference,
            dealerId: dealer.id,
            partyId: farmer.id,
            partyType: "CUSTOMER",
          },
        });
      }

      // Cashflow v2 mirror. Only the farmerPayout leg moves cash — the
      // totalProceeds already came in via each broiler sale's
      // DealerSalePayment mirror, and margin is derived. The internal
      // recordAccountPayment calls above omit cashbook params so they don't
      // trigger the ledger mirror.
      if (farmerPayout > 0) {
        const accountId =
          cashbookAccountId ?? (await ensureCashAccountId(tx, dealerOwnerId));
        await postBroilerSettlementPayoutMovement({
          tx,
          userId: dealerOwnerId,
          broilerSaleSettlementId: created.id,
          accountId,
          amount: farmerPayout,
          date: settlementDate,
          farmerName: farmer.name,
          recordedById: recordedById as string,
          notes: notes?.trim() || null,
        });
      }

      await writeBusinessAudit(req, {
        action: "dealer.broiler_settlement.completed",
        targetType: "BroilerSaleSettlement",
        targetId: created.id,
        description: `Settled Broiler sales for ${farmer.name}`,
        businessType: "DEALER",
        businessId: dealer.id,
        metadata: { totalProceeds, marginAmount: margin, creditRecovered, farmerPayout, saleCount: unsettledSales.length },
      }, tx);

      return tx.broilerSaleSettlement.findUnique({
        where: { id: created.id },
        include: { farmer: { select: { id: true, name: true, balance: true } }, sales: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    return res.status(201).json({ success: true, data: settlement });
  } catch (error: any) {
    console.error("Settle Broiler sales error:", error);
    return res.status(400).json({ message: error.message || "Unable to settle Broiler sales" });
  }
};

// ==================== REVERSE BROILER SETTLEMENT ====================
export const reverseSettlement = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId as string;
    const { settlementId } = req.params;

    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
      select: { id: true, ownerId: true },
    });
    if (!dealer || !dealer.ownerId) return res.status(404).json({ message: "Dealer not found" });
    const dealerOwnerId = dealer.ownerId;

    const purgedImageUrls: Array<string | null> = [];
    await prisma.$transaction(async (tx) => {
      const settlement = await tx.broilerSaleSettlement.findUnique({
        where: { id: settlementId },
        include: {
          sales: { select: { id: true } },
          farmer: { select: { id: true, name: true } },
        },
      });
      if (!settlement) throw new Error("Settlement not found");
      if (settlement.dealerId !== dealer.id) throw new Error("Settlement not found");

      // If a NEWER lot is already open for this farmer (sales or purchases
      // with settlementId=null), reversing this settlement would merge the
      // old lot's records with the current open lot and the next
      // settlement would settle them together. Block it — the dealer must
      // reverse the newer settlement OR clear the open lot before they can
      // re-open this one.
      const [openSales, openPurchases] = await Promise.all([
        tx.dealerSale.count({
          where: {
            dealerId: dealer.id,
            sourceFarmerId: settlement.farmerId,
            isChickenSale: true,
            settlementId: null,
          },
        }),
        tx.dealerBroilerPurchase.count({
          where: {
            dealerId: dealer.id,
            sourceFarmerId: settlement.farmerId,
            settlementId: null,
          },
        }),
      ]);
      if (openSales > 0 || openPurchases > 0) {
        const err: any = new Error(
          "Cannot reverse: a newer lot is already open for this farmer. Settle or clear the current lot first.",
        );
        err.code = "OPEN_LOT_EXISTS";
        throw err;
      }

      purgedImageUrls.push(settlement.receiptUrl);

      // Resolve the key used on this settlement's ledger entries.
      //
      // Post-fix settlements use `BROILER-SETTLEMENT-${full-cuid}` for the
      // ledger key regardless of whether the user also typed a settlement
      // reference for display. Pre-fix settlements may still live in two
      // legacy shapes:
      //   - reference=null: ledger key is `BROILER-SETTLEMENT-${slice-8}`.
      //   - reference="user text": ledger key is the user's text.
      //
      // The legacy user-text form is the collision risk the fix closes. We
      // still read it so pre-fix settlements remain reversible for existing
      // users, but we try the safe generated key first — only pre-fix
      // settlements fall through to the legacy formula. The follow-up note
      // in SECURITY_FOLLOWUPS.md explains the one-shot backfill that would
      // migrate the remaining pre-fix rows to the safe shape.
      const newKey = `BROILER-SETTLEMENT-${settlement.id}`;
      const legacyKey =
        settlement.reference?.trim() ||
        `BROILER-SETTLEMENT-${settlement.id.slice(-8).toUpperCase()}`;

      // 1. Unlink all sales from this settlement.
      await tx.dealerSale.updateMany({
        where: { settlementId: settlement.id },
        data: { settlementId: null },
      });
      // 1b. Re-open any purchases that were part of this settled lot.
      await tx.dealerBroilerPurchase.updateMany({
        where: { settlementId: settlement.id },
        data: { settlementId: null },
      });

      // 2. Reverse customer balance changes from credit recovery.
      //    recordAccountPayment(direction=RECEIVED) decremented balance and incremented totalPayments.
      const creditRecovered = Number(settlement.creditRecovered);
      if (creditRecovered > 0) {
        await tx.customer.update({
          where: { id: settlement.farmerId },
          data: {
            balance: { increment: new Prisma.Decimal(creditRecovered) },
            totalPayments: { decrement: new Prisma.Decimal(creditRecovered) },
          },
        });
      }

      // 3. Remove ledger entries written by this settlement and repair
      //    running balances. Try the safe generated key first; fall back
      //    to the legacy key only if nothing matched.
      let settlementLedgerEntries = await tx.dealerLedgerEntry.findMany({
        where: { dealerId: dealer.id, reference: newKey },
        orderBy: { createdAt: "asc" },
      });
      let effectiveReference = newKey;
      if (settlementLedgerEntries.length === 0 && legacyKey !== newKey) {
        settlementLedgerEntries = await tx.dealerLedgerEntry.findMany({
          where: { dealerId: dealer.id, reference: legacyKey },
          orderBy: { createdAt: "asc" },
        });
        effectiveReference = legacyKey;
      }
      for (const entry of settlementLedgerEntries) {
        purgedImageUrls.push(entry.imageUrl);
      }

      // Net effect on the running balance: only PAYMENT_RECEIVED entries reduce it;
      // PAYMENT_MADE (payout, no balance effect) and BROILER_SALE_MARGIN both leave
      // the running balance unchanged (their balance column equals the previous balance).
      let netLedgerEffect = 0;
      for (const entry of settlementLedgerEntries) {
        if (entry.type === "PAYMENT_RECEIVED") netLedgerEffect -= Number(entry.amount);
      }

      const oldestEntry = settlementLedgerEntries[0];
      await tx.dealerLedgerEntry.deleteMany({
        where: { dealerId: dealer.id, reference: effectiveReference },
      });

      if (oldestEntry && netLedgerEffect !== 0) {
        await tx.dealerLedgerEntry.updateMany({
          where: {
            dealerId: dealer.id,
            OR: [
              { createdAt: { gt: oldestEntry.createdAt } },
              {
                AND: [
                  { createdAt: oldestEntry.createdAt },
                  { id: { gt: oldestEntry.id } },
                ],
              },
            ],
          },
          data: { balance: { decrement: new Prisma.Decimal(netLedgerEffect) } },
        });
      }

      // Cashflow v2: remove the farmerPayout mirror so the cashbook matches
      // the reversed state. Belt-and-braces also covers any proceeds leg a
      // future change might add.
      await deleteBroilerSettlementMovements(tx, dealerOwnerId, settlement.id);

      // 4. Delete the settlement record (sales are already unlinked above so Restrict constraint allows this).
      await tx.broilerSaleSettlement.delete({ where: { id: settlement.id } });

      await writeBusinessAudit(req, {
        action: "dealer.broiler_settlement.reversed",
        targetType: "BroilerSaleSettlement",
        targetId: settlement.id,
        description: `Reversed Broiler settlement for ${settlement.farmer.name}`,
        businessType: "DEALER",
        businessId: dealer.id,
        metadata: {
          totalProceeds: Number(settlement.totalProceeds),
          marginAmount: Number(settlement.marginAmount),
          creditRecovered,
          farmerPayout: Number(settlement.farmerPayout),
          saleCount: settlement.sales.length,
        },
      }, tx);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    cleanupUploadedImages(purgedImageUrls, userId);

    return res.status(200).json({ success: true, message: "Settlement reversed successfully" });
  } catch (error: any) {
    if (error.message === "Settlement not found") {
      return res.status(404).json({ message: "Settlement not found" });
    }
    if (error.code === "OPEN_LOT_EXISTS") {
      return res.status(409).json({
        success: false,
        code: "OPEN_LOT_EXISTS",
        message: error.message,
      });
    }
    console.error("Reverse settlement error:", error);
    return res.status(400).json({ message: error.message || "Unable to reverse settlement" });
  }
};

// ==================== CHICKEN SALES BY SOURCE FARMER ====================
export const getChickenSalesByFarmer = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const { sourceFarmerId } = req.query;

    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
      select: { id: true },
    });
    if (!dealer) {
      return res.status(404).json({ message: "Dealer not found" });
    }

    if (sourceFarmerId) {
      const sourceFarmer = await prisma.customer.findFirst({
        where: { id: sourceFarmerId as string, userId: userId as string, farmerId: null },
        select: { id: true },
      });
      if (!sourceFarmer) {
        return res.status(404).json({ message: "Source farmer not found" });
      }
    }

    // A lot's farmer appears on the card if it has open sales OR open
    // purchases. Fetching both separately and unioning covers the
    // "purchase-only" state (dealer recorded a purchase, then deleted the
    // sales or hasn't entered them yet) — otherwise the card would
    // silently hide the purchase AND block settlement reversal with no
    // UI explanation.
    const [groupedSales, groupedPurchases] = await Promise.all([
      prisma.dealerSale.groupBy({
        by: ["sourceFarmerId"],
        where: {
          dealerId: dealer.id,
          farmerId: null,
          accountId: null,
          isChickenSale: true,
          settlementId: null,
          sourceFarmerId: sourceFarmerId
            ? (sourceFarmerId as string)
            : { not: null },
        },
        _sum: { totalAmount: true },
        _count: { _all: true },
        _max: { date: true },
      }),
      prisma.dealerBroilerPurchase.groupBy({
        by: ["sourceFarmerId"],
        where: {
          dealerId: dealer.id,
          settlementId: null,
          ...(sourceFarmerId
            ? { sourceFarmerId: sourceFarmerId as string }
            : {}),
        },
        _count: { _all: true },
      }),
    ]);

    const salesGroupMap = new Map<string, (typeof groupedSales)[number]>();
    for (const g of groupedSales) {
      if (g.sourceFarmerId) salesGroupMap.set(g.sourceFarmerId, g);
    }
    const purchaseOnlyFarmerIds = groupedPurchases
      .map((p) => p.sourceFarmerId)
      .filter((id): id is string => !!id && !salesGroupMap.has(id));

    const sourceFarmerIds = [
      ...Array.from(salesGroupMap.keys()),
      ...purchaseOnlyFarmerIds,
    ];
    const sourceFarmers = await prisma.customer.findMany({
      where: { id: { in: sourceFarmerIds }, userId: userId as string },
      select: { id: true, name: true, phone: true, address: true, balance: true },
    });
    const farmersById = new Map(sourceFarmers.map((farmer) => [farmer.id, farmer]));

    // For each farmer bucket, fetch:
    //   (1) purchase aggregate — scoped to purchases still linked to the
    //       OPEN lot (`settlementId: null`). A lot is defined by settlement
    //       actions, not dates: on settle the controller stamps every
    //       open purchase with the new settlement id, on reverse it nulls
    //       them back out. No date-based heuristic.
    //   (2) unsettled sales list — up to 25 most-recent, with buyer name
    //       and line-item weight/rate so the frontend can render the
    //       "Show sales" mini-table without a second fetch.
    // Parallelised across farmers so N=10 doesn't N-query serially.
    const perFarmerData = await Promise.all(
      sourceFarmerIds.map(async (farmerId) => {
        const purchaseWhere = {
          dealerId: dealer.id,
          sourceFarmerId: farmerId,
          settlementId: null,
        };
        const [purchaseAgg, sales] = await Promise.all([
          prisma.dealerBroilerPurchase.aggregate({
            where: purchaseWhere,
            _sum: {
              weightKg: true,
              totalCost: true,
              broilerCount: true,
            },
            _max: { date: true },
            _count: { _all: true },
          }),
          prisma.dealerSale.findMany({
            where: {
              dealerId: dealer.id,
              sourceFarmerId: farmerId,
              isChickenSale: true,
              settlementId: null,
            },
            select: {
              id: true,
              invoiceNumber: true,
              date: true,
              totalAmount: true,
              paidAmount: true,
              customer: { select: { id: true, name: true } },
              items: {
                select: {
                  quantity: true,
                  unitPrice: true,
                  broilerCount: true,
                },
                take: 1,
                orderBy: { id: "asc" },
              },
            },
            orderBy: { date: "desc" },
            take: 25,
          }),
        ]);

        const totalWeightKg = Number(purchaseAgg._sum.weightKg || 0);
        const totalCost = Number(purchaseAgg._sum.totalCost || 0);
        const purchase = purchaseAgg._count._all > 0
          ? {
              totalWeightKg,
              totalCost,
              totalBroilerCount: Number(purchaseAgg._sum.broilerCount || 0),
              recordCount: purchaseAgg._count._all,
              latestPurchaseDate: purchaseAgg._max.date,
              averageRatePerKg: totalWeightKg > 0
                ? Math.round((totalCost / totalWeightKg) * 100) / 100
                : 0,
            }
          : null;
        return { farmerId, purchase, sales };
      })
    );
    const perFarmerById = new Map(perFarmerData.map((r) => [r.farmerId, r]));

    // Build rows for every farmer in the union (open sales OR open
    // purchases). Purchase-only farmers get saleCount=0 / tentativeRevenue=0
    // — the UI must then disable Settle because the server also refuses to
    // settle a farmer with zero open sales.
    const data = sourceFarmerIds.flatMap((farmerId) => {
      const farmer = farmersById.get(farmerId);
      if (!farmer) return [];
      const salesGroup = salesGroupMap.get(farmerId);
      const extra = perFarmerById.get(farmerId);
      return [{
        sourceFarmerId: farmer.id,
        sourceFarmer: farmer,
        saleCount: salesGroup?._count._all ?? 0,
        tentativeRevenue: Number(salesGroup?._sum.totalAmount ?? 0),
        latestSaleDate: salesGroup?._max.date ?? null,
        existingDueAmount: Number(farmer.balance || 0),
        purchase: extra?.purchase ?? null,
        sales: (extra?.sales ?? []).map((s) => {
          const item = s.items[0];
          return {
            id: s.id,
            invoiceNumber: s.invoiceNumber,
            date: s.date,
            buyerName: s.customer?.name ?? null,
            weightKg: item ? Number(item.quantity) : 0,
            ratePerKg: item ? Number(item.unitPrice) : 0,
            broilerCount: item ? item.broilerCount : null,
            totalAmount: Number(s.totalAmount),
            paidAmount: Number(s.paidAmount),
            dueAmount: Math.max(0, Number(s.totalAmount) - Number(s.paidAmount)),
          };
        }),
      }];
    });
    // Sort by tentative revenue first (matches the pre-union ordering), then
    // bubble purchase-only rows (revenue=0) to the top — they are the ones
    // most likely needing the dealer's attention.
    data.sort((a, b) => {
      if (a.saleCount === 0 && b.saleCount > 0) return -1;
      if (b.saleCount === 0 && a.saleCount > 0) return 1;
      return b.tentativeRevenue - a.tentativeRevenue;
    });

    return res.status(200).json({ success: true, data });
  } catch (error: any) {
    console.error("Get chicken sales by farmer error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== DELETE DEALER SALE (MANUAL CUSTOMER ONLY) ====================
export const deleteDealerSale = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const userId = req.userId;
    const { id } = req.params;
    const { password } = req.body ?? {};

    if (!password || typeof password !== "string") {
      return res.status(400).json({
        success: false,
        message: "Password confirmation is required for deletion",
      });
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const isValidPassword = await bcrypt.compare(password, user.password);
    if (!isValidPassword) {
      return res.status(401).json({
        success: false,
        message: "Invalid password. Deletion cancelled.",
      });
    }

    const dealer = await prisma.dealer.findUnique({
      where: { ownerId: userId },
      select: { id: true },
    });
    if (!dealer) {
      return res.status(404).json({ message: "Dealer not found" });
    }

    // Verify sale belongs to dealer.
    const sale = await prisma.dealerSale.findFirst({
      where: {
        id,
        dealerId: dealer.id,
        farmerId: null,
        accountId: null,
      },
    });
    if (!sale) {
      return res.status(404).json({ message: "Sale not found" });
    }

    await DealerService.deleteDealerSale({
      saleId: id,
      dealerId: dealer.id,
      ownerUserId: userId as string,
    });

    await writeBusinessAudit(req, {
      action: sale.isSupplierSettlementSale
        ? "dealer.supplier_settlement_sale.deleted"
        : "dealer.sale.deleted",
      targetType: "DealerSale",
      targetId: id,
      description: sale.isSupplierSettlementSale
        ? "Deleted a supplier settlement sale and returned its stock"
        : "Deleted a sale and returned its stock",
      businessType: "DEALER",
      businessId: dealer.id,
      metadata: {
        totalAmount: Number(sale.totalAmount),
        isSupplierSettlementSale: sale.isSupplierSettlementSale,
      },
    });

    return res.status(200).json({
      success: true,
      message: "Sale deleted and inventory reverted successfully",
    });
  } catch (error: any) {
    console.error("Delete dealer sale error:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal server error",
    });
  }
};
