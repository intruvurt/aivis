import express from "express";
import { publish } from "./bus.js";
import { sseHandler } from "./sse.js";
import {
  getCrossPageEntities,
  indexCrossPageContent,
  querySemanticIndex,
  type SourcePage,
} from "./semanticIndexing.js";

const app = express();
app.use(express.json());

function parsePages(payload: unknown): SourcePage[] {
  if (!payload || typeof payload !== "object") return [];

  const pages = (payload as { pages?: unknown }).pages;
  if (!Array.isArray(pages)) return [];

  return pages
    .filter((page) => page && typeof page === "object")
    .map((page) => {
      const candidate = page as Partial<SourcePage>;

      return {
        url: String(candidate.url || ""),
        title: candidate.title ? String(candidate.title) : undefined,
        content: String(candidate.content || ""),
        metadata:
          candidate.metadata && typeof candidate.metadata === "object"
            ? candidate.metadata
            : undefined,
      };
    })
    .filter((page) => page.url.length > 0 && page.content.length > 0);
}

app.post("/api/analyze", async (req, res) => {
  const jobId = crypto.randomUUID();
  const pages = parsePages(req.body);

  if (pages.length > 0) {
    indexCrossPageContent(jobId, pages);
  }

  await publish({
    id: crypto.randomUUID(),
    job_id: jobId,
    type: "ANALYZE_CREATED",
    payload: {
      ...req.body,
      pages,
    },
    ts: new Date().getTime()
  });

  res.json({
    jobId,
    status: "queued",
    indexed_pages: pages.length,
  });
});

app.post("/api/semantic/index", (req, res) => {
  const pages = parsePages(req.body);
  const jobId = String(req.body?.jobId || crypto.randomUUID());

  if (pages.length === 0) {
    return res.status(400).json({
      error: "Expected payload.pages with at least one { url, content } object",
    });
  }

  const summary = indexCrossPageContent(jobId, pages);

  return res.json({
    ok: true,
    jobId,
    summary,
  });
});

app.post("/api/semantic/query", (req, res) => {
  const jobId = String(req.body?.jobId || "");
  const query = String(req.body?.query || "").trim();

  if (!jobId || !query) {
    return res.status(400).json({
      error: "Expected jobId and query",
    });
  }

  const results = querySemanticIndex(jobId, query, {
    topK: Number(req.body?.topK || 8),
    lexicalWeight: Number(req.body?.lexicalWeight || 0.35),
    semanticWeight: Number(req.body?.semanticWeight || 0.65),
  });

  return res.json({
    ok: true,
    jobId,
    query,
    result_count: results.length,
    results,
  });
});

app.get("/api/semantic/entities/:jobId", (req, res) => {
  const entities = getCrossPageEntities(req.params.jobId);

  return res.json({
    ok: true,
    jobId: req.params.jobId,
    entity_count: entities.length,
    entities,
  });
});

app.get("/api/live/:jobId", sseHandler);

app.listen(3000, () => {
  console.log("API running on :3000");
});
