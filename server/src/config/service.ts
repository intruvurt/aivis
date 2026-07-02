// src/config/service.ts
export function getServiceConfig() {
  return {
    apiBase: process.env.API_BASE ?? "http://localhost:3000",
    workerBase: process.env.WORKER_BASE ?? "http://localhost:4000",
    redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379"
  };
}