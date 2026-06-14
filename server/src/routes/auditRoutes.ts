import express from "express";
import { body, param } from "express-validator";
import {
  createAudit,
  getAudits,
  getAuditById,
  updateAuditStatus,
  cancelAudit
} from "../controllers/auditController.js";
import { authRequired } from "../middleware/authRequired.js";
import { usageGate } from "../middleware/usageGate.js";
import { incrementUsage } from "../middleware/incrementUsage.js";

const router = express.Router();

// POST /api/audits — creates and queues a new audit; counts against monthly quota
router.post(
  "/",
  authRequired,
  usageGate,
  [
    body("url").isURL().withMessage("Valid URL is required")
  ],
  incrementUsage,
  createAudit
);

router.get("/", authRequired, getAudits);
router.get("/:id", authRequired, getAuditById);

// PUT /api/audits/:id — status mutations don't consume quota (admin/internal use)
router.put(
  "/:id",
  authRequired,
  [
    body("status").optional().isIn(['pending', 'processing', 'completed', 'failed']).withMessage("Invalid status value"),
    body("id").optional().isUUID().withMessage("ID must be a valid UUID")
  ],
  updateAuditStatus
);

// POST /api/audits/:id/cancel — cancellation doesn't consume quota
router.post(
  "/:id/cancel",
  authRequired,
  [
    param("id").isUUID().withMessage("ID must be a valid UUID")
  ],
  cancelAudit
);

export default router;
