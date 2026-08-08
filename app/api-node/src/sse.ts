import { Request, Response } from "express";
import Redis from "ioredis";

export function sseHandler(req: Request, res: Response) {
  const jobId = req.params.jobId;

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive"
  });

  const redis = new Redis("process.env.REDIS_URL");

  redis.subscribe("aivis_live");

  redis.on("message", (_, msg) => {
    let event: { job_id?: string };

    try {
      event = JSON.parse(msg);
    } catch {
      return;
    }

    if (event.job_id !== jobId) return;

    res.write(`data: ${JSON.stringify(event)}\n\n`);
  });

  req.on("close", () => {
    void redis.unsubscribe("aivis_live");
    redis.disconnect();
  });
}
