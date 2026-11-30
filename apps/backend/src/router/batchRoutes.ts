import { Router } from "express";
import {
  getAllBatches,
  getBatchById,
  getFarmBatches,
  createBatch,
  updateBatch,
  deleteBatch,
  updateBatchStatus,
  closeBatch,
  getBatchAnalytics,
  getBatchFcrHistory,
  getBatchEggCost,
  patchBatchEggCostSettings,
  getBatchBirdCost,
  patchBatchMarketRate,
  getBatchClosureSummary,
} from "../controller/batchController";
import {
  getEggProductionByBatch,
  createEggProduction,
  updateEggProduction,
  deleteEggProduction,
} from "../controller/eggProductionController";
import {
  getBatchNotes,
  createBatchNote,
  updateBatchNote,
  deleteBatchNote,
} from "../controller/batchNoteController";
import {
  createBatchShareLink,
  deleteBatchShareLink,
  getBatchShareLinks,
} from "../controller/batchShareController";
import { authMiddleware, requireStaffPermission } from "../middelware/middelware";
import { StaffPermission, UserRole } from "@prisma/client";
import { auditSuccessfulFarmerMutation } from "../middelware/farmerAuditMiddleware";

const batchRouter = Router();

// Apply auth middleware to all routes
batchRouter.use((req, res, next) => {
  authMiddleware(req, res, next, ["OWNER"]); // Allow all authenticated users
});
batchRouter.use(requireStaffPermission(StaffPermission.FARMER_MANAGE_OPERATIONS));
batchRouter.use(auditSuccessfulFarmerMutation);

// ==================== BATCH ROUTES ====================

// Get all batches (with role-based filtering)
batchRouter.get("/", getAllBatches);

// Get farm batches
batchRouter.get("/farm/:farmId", getFarmBatches);

// Get batch by ID
batchRouter.get("/:id", getBatchById);

// Get batch analytics
batchRouter.get("/:id/analytics", getBatchAnalytics);

// Get saved FCR points for table and future charts
batchRouter.get("/:id/fcr-history", getBatchFcrHistory);

// Cost per egg views for a layer batch (Egg cost tab)
batchRouter.get("/:id/egg-cost", getBatchEggCost);
batchRouter.patch("/:id/egg-cost-settings", patchBatchEggCostSettings);
batchRouter.get("/:id/bird-cost", getBatchBirdCost);
batchRouter.patch("/:id/market-rate", patchBatchMarketRate);

// Get batch closure summary (for completed batches)
batchRouter.get("/:id/closure-summary", getBatchClosureSummary);

// Batch notes
batchRouter.get("/:id/notes", getBatchNotes);
batchRouter.post("/:id/notes", createBatchNote);
batchRouter.put("/:id/notes/:noteId", updateBatchNote);
batchRouter.delete("/:id/notes/:noteId", deleteBatchNote);

// Share links (read-only health report for a vet; no money)
batchRouter.get("/:id/share-links", getBatchShareLinks);
batchRouter.post("/:id/share-links", createBatchShareLink);
batchRouter.delete("/:id/share-links/:linkId", deleteBatchShareLink);

// Egg production (Layers batches only)
batchRouter.get("/:id/egg-production", getEggProductionByBatch);
batchRouter.post("/:id/egg-production", createEggProduction);
batchRouter.put("/:id/egg-production/:recordId", updateEggProduction);
batchRouter.delete("/:id/egg-production/:recordId", deleteEggProduction);

// Create batch
batchRouter.post("/", createBatch);

// Update batch
batchRouter.put("/:id", updateBatch);

// Update batch status
batchRouter.patch("/:id/status", updateBatchStatus);

// Close batch (specific endpoint for proper batch closure)
batchRouter.post("/:id/close", closeBatch);

// Delete batch
batchRouter.delete("/:id", deleteBatch);

export default batchRouter;
