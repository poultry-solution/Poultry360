import express from "express";
import authRoutes from "./authRoutes";
import staffAuthRoutes from "./staffAuthRoutes";
import userRoutes from "./userRoutes";
import farmRoutes from "./farmRoutes";
import batchRoutes from "./batchRoutes";
import dealerRoutes from "./dealerRoutes";
import dealerProductRoutes from "./dealerProductRoutes";
import dealerSaleRoutes from "./dealerSaleRoutes";
import companyDealerAccountRoutes from "./companyDealerAccountRoutes";
import dealerLedgerRoutes from "./dealerLedgerRoutes";
import dealerCashflowRoutes from "./dealerCashflowRoutes";
import companyCashflowRoutes from "./companyCashflowRoutes";
import hatcheryCashflowRoutes from "./hatcheryCashflowRoutes";
import farmerCashInHandRoutes from "./farmerCashInHandRoutes";
import farmerCashflowRoutes from "./farmerCashflowRoutes";
import farmerFcrSettingsRoutes from "./farmerFcrSettingsRoutes";
import companyProductRoutes from "./companyProductRoutes";
import companySaleRoutes from "./companySaleRoutes";
import companySupplierRoutes from "./companySupplierRoutes";
import companyRawMaterialRoutes from "./companyRawMaterialRoutes";
import companyPurchaseRoutes from "./companyPurchaseRoutes";
import companyProductionRoutes from "./companyProductionRoutes";
import companyLedgerRoutes from "./companyLedgerRoutes";
import companyAnalyticsRoutes from "./companyAnalyticsRoutes";
import inventoryRoutes from "./inventoryRoutes";
import eggInventoryRoutes from "./eggInventoryRoutes";
import eggTypeRoutes from "./eggTypeRoutes";
import expenseRoutes from "./expenseRoutes";
import salesRoutes from "./salesRoutes";
import dashboardRoutes from "./dashboardRoutes";
import analyticsRoutes from "./analyticsRoutes";
import mortalityRoutes from "./mortalityRoutes";
import weightRoutes from "./weightRoutes";
import accountRoutes from "./accountRoutes";
import adminCompanyRoutes from "./adminCompanyRoutes";
import adminDealerRoutes from "./adminDealerRoutes";
import adminUserRoutes from "./adminUserRoutes";
import adminBlogPostRoutes from "./adminBlogPostRoutes";
import adminPaymentApprovalsRoutes from "./adminPaymentApprovalsRoutes";
import adminDemoEnquiryRoutes from "./adminDemoEnquiryRoutes";
import adminLandingContactRoutes from "./adminLandingContactRoutes";
import adminLandingReviewRoutes from "./adminLandingReviewRoutes";
import adminDashboardRoutes from "./adminDashboardRoutes";
import adminFinanceRoutes from "./adminFinanceRoutes";
import publicRoutes from "./publicRoutes";
import feedbackPopupRoutes from "./feedbackPopupRoutes";
import dealerManualCompanyRoutes from "./dealerManualCompanyRoutes";
import dealerSettingsRoutes from "./dealerSettingsRoutes";
import billSettingsRoutes from "./billSettingsRoutes";
import uploadRoutes from "./uploadRoutes";
import reminderRoutes from "./reminderRoutes";
import listForSaleRoutes from "./listForSaleRoutes";
import staffRoutes from "./staffRoutes";
import pushRoutes from "./pushRoutes";
import notificationRoutes from "./notificationRoutes";
import onboardingPaymentRoutes from "./onboardingPaymentRoutes";
import hatcherySupplierRoutes from "./hatcherySupplierRoutes";
import hatcheryInventoryRoutes from "./hatcheryInventoryRoutes";
import hatcheryBatchRoutes from "./hatcheryBatchRoutes";
import hatcheryEggTypeRoutes from "./hatcheryEggTypeRoutes";
import hatcheryIncubationRoutes from "./hatcheryIncubationRoutes";
import hatcheryPartyRoutes from "./hatcheryPartyRoutes";
import hatcherySaleRoutes from "./hatcherySaleRoutes";
import hatcheryAnalyticsRoutes from "./hatcheryAnalyticsRoutes";
import hatcheryProductRoutes from "./hatcheryProductRoutes";
import hatcheryProductionRoutes from "./hatcheryProductionRoutes";
import farmerProductRoutes from "./farmerProductRoutes";
import farmerProductionRoutes from "./farmerProductionRoutes";
import accountFeatureRoutes from "./accountFeatureRoutes";
import assistantRoutes from "./assistantRoutes";
import adminAssistantRoutes from "./adminAssistantRoutes";
import { accountBusinessAuditRoutes, adminBusinessAuditRoutes, dealerBusinessAuditRoutes } from "./businessAuditRoutes";

// Test routes (only in test environment). Two independent gates on
// purpose — these routes nuke the DB and bypass onboarding, so setting
// NODE_ENV=test alone must never be enough to light them up. Also require
// the DB to be a local one, verified by parsing DATABASE_URL and comparing
// hostname against an exact allowlist. The earlier regex was unsafe: a
// prod URL whose password, username, or query carried the substring
// "localhost" or "_test" would have slipped through.
let testRoutes: express.Router | null = null;
const isLocalDb = (() => {
  const raw = process.env.DATABASE_URL;
  if (!raw) return false;
  try {
    const host = new URL(raw).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
})();
if (process.env.NODE_ENV === 'test' && isLocalDb) {
  testRoutes = require('../routes/test.routes').default;
}

const router = express.Router();

router.use("/auth", authRoutes);
router.use("/staff-auth", staffAuthRoutes);
router.use("/users", userRoutes);
router.use("/account-features", accountFeatureRoutes);
router.use("/assistant", assistantRoutes);
router.use("/admin/assistant", adminAssistantRoutes);
router.use("/farms", farmRoutes);
router.use("/batches", batchRoutes);
router.use("/dealers", dealerRoutes);
router.use("/dealer/products", dealerProductRoutes);
router.use("/dealer/sales", dealerSaleRoutes);
router.use("/", companyDealerAccountRoutes); // Account routes for both company and dealer
router.use("/dealer/ledger", dealerLedgerRoutes);
router.use("/dealer/cashflow", dealerCashflowRoutes);
router.use("/company/cashflow", companyCashflowRoutes);
router.use("/dealer/activity", dealerBusinessAuditRoutes);
router.use("/business-activity", accountBusinessAuditRoutes);
router.use("/farmer/cash-in-hand", farmerCashInHandRoutes);
router.use("/farmer/cashflow", farmerCashflowRoutes);
router.use("/farmer/fcr-settings", farmerFcrSettingsRoutes);
router.use("/farmer/products", farmerProductRoutes);
router.use("/farmer/production", farmerProductionRoutes);
router.use("/dealer/manual-companies", dealerManualCompanyRoutes);
router.use("/dealer/settings", dealerSettingsRoutes);
router.use("/bill-settings", billSettingsRoutes);
router.use("/company/products", companyProductRoutes);
router.use("/company/sales", companySaleRoutes);
router.use("/company/suppliers", companySupplierRoutes);
router.use("/company/raw-materials", companyRawMaterialRoutes);
router.use("/company/purchases", companyPurchaseRoutes);
router.use("/company/production", companyProductionRoutes);
router.use("/company/ledger", companyLedgerRoutes);
router.use("/company/analytics", companyAnalyticsRoutes);
router.use("/company/staff", staffRoutes);
router.use("/inventory", inventoryRoutes);
router.use("/egg-inventory", eggInventoryRoutes);
router.use("/egg-types", eggTypeRoutes);
router.use("/expenses", expenseRoutes);
router.use("/sales", salesRoutes);
router.use("/dashboard", dashboardRoutes);
router.use("/analytics", analyticsRoutes);
router.use("/mortalities", mortalityRoutes);
router.use("/batches", weightRoutes); // Weight routes for batches
router.use("/account", accountRoutes);
router.use("/admin/companies", adminCompanyRoutes);
router.use("/admin/dealers", adminDealerRoutes);
router.use("/admin/users", adminUserRoutes);
router.use("/admin/activity", adminBusinessAuditRoutes);
router.use("/admin/blog-posts", adminBlogPostRoutes);
router.use("/admin/payment-approvals", adminPaymentApprovalsRoutes);
router.use("/admin/demo-enquiries", adminDemoEnquiryRoutes);
router.use("/admin/landing-contacts", adminLandingContactRoutes);
router.use("/admin/landing-reviews", adminLandingReviewRoutes);
router.use("/admin/dashboard", adminDashboardRoutes);
router.use("/admin/finances", adminFinanceRoutes);
router.use("/onboarding/payment", onboardingPaymentRoutes);
router.use("/hatchery/suppliers", hatcherySupplierRoutes);
router.use("/hatchery/inventory", hatcheryInventoryRoutes);
router.use("/hatchery/products", hatcheryProductRoutes);
router.use("/hatchery/production", hatcheryProductionRoutes);
router.use("/hatchery/batches", hatcheryBatchRoutes);
router.use("/hatchery/egg-types", hatcheryEggTypeRoutes);
router.use("/", hatcheryIncubationRoutes);
router.use("/", hatcheryPartyRoutes);
router.use("/", hatcherySaleRoutes);
router.use("/hatchery/staff", staffRoutes);
router.use("/hatchery/analytics", hatcheryAnalyticsRoutes);
router.use("/hatchery/cashflow", hatcheryCashflowRoutes);
router.use("/public", publicRoutes);
router.use("/feedback/popup", feedbackPopupRoutes);
router.use("/upload", uploadRoutes);
router.use("/reminders", reminderRoutes);
router.use("/farmer/list-for-sale", listForSaleRoutes);
router.use("/farmer/staff", staffRoutes);
router.use("/dealer/staff", staffRoutes);
router.use("/push", pushRoutes);
router.use("/notifications", notificationRoutes);

// Test routes (only in test environment)
if (testRoutes) {
  router.use("/test", testRoutes);
}

export default router;
