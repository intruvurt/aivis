import { Router } from "express";
import { authRequired } from "../middleware/authRequired.js";
import {
  cancelSiteCrawl,
  getCrawlProgressSnapshot,
  getCrawlReport,
  getWorkerHealth,
  startSiteCrawl,
  streamCrawlProgress,
} from "../controllers/siteCrawlController.js";

const siteCrawlRouter = Router();

siteCrawlRouter.get("/workers/health", authRequired, getWorkerHealth);
siteCrawlRouter.post("/start", authRequired, startSiteCrawl);
siteCrawlRouter.get("/:jobId/stream", authRequired, streamCrawlProgress);
siteCrawlRouter.get("/:jobId/progress", authRequired, getCrawlProgressSnapshot);
siteCrawlRouter.get("/:jobId/report", authRequired, getCrawlReport);
siteCrawlRouter.post("/:jobId/cancel", authRequired, cancelSiteCrawl);

export default siteCrawlRouter;
