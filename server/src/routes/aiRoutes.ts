import express from "express";
import { body } from "express-validator";
import { analyzeWebsite } from "../controllers/aiController.js";
import { authRequired } from "../middleware/authRequired.js";

const router = express.Router();

router.post(
  "/analyze",
  authRequired,
  [body("auditId").isUUID().withMessage("auditId must be a valid UUID")],
  analyzeWebsite
);

export default router;
