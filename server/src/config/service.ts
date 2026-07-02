export type ServiceConfig = {
  apiBase: string;
  workerBase: string;
  redisUrl: string;
};

export function getServiceConfig(): ServiceConfig {
  const config: ServiceConfig = {
    apiBase: process.env.API_BASE ?? "http://localhost:3000",
    workerBase: process.env.WORKER_BASE ?? "http://localhost:4000",
    redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379"
  };

  // 🔒 Hard fail guard (production safety)
  if (process.env.NODE_ENV === "production") {
    if (config.apiBase.includes("localhost")) {
      throw new Error("Invalid production config: localhost detected (apiBase)");
    }

    if (config.workerBase.includes("localhost")) {
      throw new Error("Invalid production config: localhost detected (workerBase)");
    }

    if (config.redisUrl.includes("localhost")) {
      throw new Error("Invalid production config: localhost detected (redisUrl)");
    }
  }

  return config;
}