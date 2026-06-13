import express from "express";
import { body } from "express-validator";
import {
  createAudit,
  getAudits,
  getAuditById,
  updateAuditStatus
} from "../controllers/auditController.js";
import { authRequired } from "../middleware/authRequired.js";

const router = express.Router();

router.post(
  "/",
  authRequired,
  [
    body("url").isURL().withMessage("Valid URL is required")
  ],
  createAudit
);

router.get("/", authRequired, getAudits);
router.get("/:id", authRequired, getAuditById);
router.put(
  "/:id",
  authRequired,
  [
    body("status").optional().isIn(['pending', 'processing', 'completed', 'failed']).withMessage("Invalid status value"),
    body("id").optional().isUUID().withMessage("ID must be a valid UUID")
  ],
  updateAuditStatus
);

export default router;
