import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

const db = vi.hoisted(() => ({
  paused: new Map<string, Date>(),
  calls: [] as string[],
}));

vi.mock("../services/postgresql.js", () => ({
  getPool: () => ({
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      db.calls.push(sql);
      const id = String(params[0] ?? "");
      if (/INSERT INTO user_monitoring_pauses/.test(sql)) {
        if (!db.paused.has(id)) db.paused.set(id, new Date("2026-12-18T23:50:00Z"));
        return { rows: [] };
      }
      if (/DELETE FROM user_monitoring_pauses/.test(sql)) {
        db.paused.delete(id);
        return { rows: [] };
      }
      if (/SELECT paused_at FROM user_monitoring_pauses/.test(sql)) {
        const at = db.paused.get(id);
        return { rows: at ? [{ paused_at: at }] : [] };
      }
      return { rows: [] };
    }),
  }),
}));

const timers = vi.hoisted(() => ({
  stopped: [] as string[],
  started: [] as string[],
}));
vi.mock("../services/citationScheduler.js", () => ({
  listScheduledJobs: vi.fn(async () => [
    { id: "job-on", is_active: true },
    { id: "job-off", is_active: false },
  ]),
  stopJobTimer: (id: string) => timers.stopped.push(id),
  startJobTimer: (job: { id: string }) => timers.started.push(job.id),
}));

import {
  getMonitoringPause,
  isMonitoringPaused,
  notPausedSql,
  setMonitoringPaused,
} from "../services/monitoringPause.js";

const U = "11111111-1111-4111-8111-111111111111";

describe("pause all monitoring", () => {
  beforeEach(() => {
    db.paused.clear();
    db.calls = [];
    timers.stopped = [];
    timers.started = [];
  });

  it("is not paused by default", async () => {
    expect(await getMonitoringPause(U)).toEqual({ paused: false, pausedAt: null });
  });

  it("pauses, stops the in-process citation timers, and reports the time", async () => {
    const state = await setMonitoringPaused(U, true);
    expect(state.paused).toBe(true);
    expect(state.pausedAt).toBe("2026-12-18T23:50:00.000Z");
    expect(timers.stopped).toEqual(["job-on", "job-off"]);
    expect(await isMonitoringPaused(U)).toBe(true);
  });

  it("resumes without touching any per-monitor setting and restarts only active timers", async () => {
    await setMonitoringPaused(U, true);
    const state = await setMonitoringPaused(U, false);
    expect(state.paused).toBe(false);
    expect(timers.started).toEqual(["job-on"]);
    expect(db.calls.some((sql) => /UPDATE (scheduled_rescans|competitor_tracking|citation_scheduled_jobs)/.test(sql))).toBe(false);
  });

  it("never deletes monitor or audit data", async () => {
    await setMonitoringPaused(U, true);
    await setMonitoringPaused(U, false);
    const deletes = db.calls.filter((sql) => /DELETE FROM/.test(sql));
    expect(deletes.every((sql) => /DELETE FROM user_monitoring_pauses/.test(sql))).toBe(true);
  });

  it("builds a gate that excludes paused users", () => {
    expect(notPausedSql("u.id")).toBe(
      "NOT EXISTS (SELECT 1 FROM user_monitoring_pauses ump WHERE ump.user_id = u.id)",
    );
  });
});

describe("every credit-spending monitor loop honours the pause", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

  it("scheduled rescans, competitor autopilot, discovery and seeds", () => {
    const src = read("../services/scheduledRescanService.ts");
    expect(src.match(/notPausedSql\('(sr|ct)\.user_id'\)/g)?.length).toBe(2);
    expect(src.match(/notPausedSql\('u\.id'\)/g)?.length).toBe(2);
  });

  it("brand integrity and project auto-scans", () => {
    expect(read("../services/brandIntegrityService.ts")).toContain("notPausedSql('u.id')");
    expect(read("../services/scheduler.ts")).toContain("notPausedSql('u.id')");
  });

  it("scheduled citation jobs and the rescan queue worker re-check at run time", () => {
    const citation = read("../services/citationScheduler.ts");
    expect(citation).toContain("SELECT is_active FROM citation_scheduled_jobs WHERE id = $1");
    expect(citation).toContain("isMonitoringPaused(job.user_id)");
    expect(read("../workers/rescanWorker.ts")).toContain("isMonitoringPaused(userId)");
  });
});
