import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { authRequired } from "../middleware/authRequired.js";
import { workspaceRequired } from "../middleware/workspaceRequired.js";
import { requireWorkspacePermission } from "../middleware/workspacePermission.js";
import {
  cancelSiteCrawl,
  getCrawlGraph,
  getCrawlHealthReport,
  getCrawlProgressSnapshot,
  getCrawlQuota,
  getCrawlReport,
  getCrawlResults,
  getWorkerHealth,
  listSiteCrawls,
  startSiteCrawl,
  streamCrawlProgress,
} from "../controllers/siteCrawlController.js";
import {
  cancelAuditListHandler,
  estimateAuditList,
  getAuditListHandler,
  listAuditListsHandler,
  startAuditList,
} from "../controllers/auditListController.js";

type Handler = (req: Request, res: Response) => Promise<unknown>;

/** Express 4 does not catch rejected promises; turn them into a 500 instead of a hung request. */
function safe(handler: Handler) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req, res).catch((err: any) => {
      console.error(
        `[SiteCrawl] ${req.method} ${req.originalUrl} failed: ${err?.message || err}`,
      );
      if (res.headersSent) return next(err);
      res
        .status(500)
        .json({
          success: false,
          code: "SITE_CRAWL_ERROR",
          error: "Something went wrong with the crawl. Try again.",
        });
    });
  };
}

const siteCrawlRouter = Router();

// Every route is scoped to the caller's workspace (x-workspace-id header).
siteCrawlRouter.use(authRequired, workspaceRequired);

siteCrawlRouter.get("/workers/health", safe(getWorkerHealth));
siteCrawlRouter.get("/quota", safe(getCrawlQuota));
siteCrawlRouter.get("/", safe(listSiteCrawls));
// URL-list audits: a full audit for each listed URL, one at a time. Registered before /:jobId routes.
siteCrawlRouter.get("/audit-lists", safe(listAuditListsHandler));
siteCrawlRouter.post(
  "/audit-lists/estimate",
  requireWorkspacePermission("audit:run"),
  safe(estimateAuditList),
);
siteCrawlRouter.post(
  "/audit-lists",
  requireWorkspacePermission("audit:run"),
  safe(startAuditList),
);
siteCrawlRouter.get("/audit-lists/:listId", safe(getAuditListHandler));
siteCrawlRouter.post(
  "/audit-lists/:listId/cancel",
  requireWorkspacePermission("audit:run"),
  safe(cancelAuditListHandler),
);
siteCrawlRouter.post(
  "/start",
  requireWorkspacePermission("audit:run"),
  safe(startSiteCrawl),
);
siteCrawlRouter.get("/:jobId/stream", safe(streamCrawlProgress));
siteCrawlRouter.get("/:jobId/progress", safe(getCrawlProgressSnapshot));
siteCrawlRouter.get("/:jobId/report", safe(getCrawlReport));
siteCrawlRouter.get("/:jobId/health", safe(getCrawlHealthReport));
siteCrawlRouter.get("/:jobId/results", safe(getCrawlResults));
siteCrawlRouter.get("/:jobId/graph", safe(getCrawlGraph));
siteCrawlRouter.post(
  "/:jobId/cancel",
  requireWorkspacePermission("audit:run"),
  safe(cancelSiteCrawl),
);

export default siteCrawlRouter;
