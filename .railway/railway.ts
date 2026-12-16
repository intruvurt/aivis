import { bucket, defineRailway, github, group, image, postgres, project, redis, service, volume } from "railway/iac";

export default defineRailway(() => {
  const PostgresWVe9 = postgres("Postgres-WVe9", { region: "us-east4-eqdc4a" });
  PostgresWVe9.deploy = { multiRegionConfig: { "us-east4-eqdc4a": { numReplicas: 1 } }, ipv6EgressEnabled: true };
  PostgresWVe9.networking = { privateNetworkEndpoint: "postgres-wve9", tcpProxies: { "5432": {} } };
  const Redis = redis("Redis", { region: "us-east4-eqdc4a" });
  Redis.deploy = { multiRegionConfig: { "us-east4-eqdc4a": { numReplicas: 1 } }, startCommand: "/bin/sh -c \"rm -rf $RAILWAY_VOLUME_MOUNT_PATH/lost+found/ && exec docker-entrypoint.sh redis-server --requirepass $REDIS_PASSWORD --save 60 1 --dir $RAILWAY_VOLUME_MOUNT_PATH\"" };
  Redis.networking = { privateNetworkEndpoint: "redis" };
  const redisVolume = volume("redis-volume", { alerts: { usage: { "100": {}, "80": {}, "95": {} } }, allowOnlineResize: true, region: "us-east4-eqdc4a", sizeMB: 5000 });
  const postgresVolumeOdyx = volume("postgres-volume-odyx", { alerts: { usage: { "100": {}, "80": {}, "95": {} } }, allowOnlineResize: true, region: "us-east4-eqdc4a", sizeMB: 5000 });
  const S33S_store = bucket("S33S_store", { region: "iad" });
  const PgBouncer = service("PgBouncer", {
    source: image("ghcr.io/railwayapp-templates/pgbouncer:1", { autoUpdates: { schedule: [{ day: 6, endHour: 6, startHour: 0 }], tagMode: "sha", type: "minor" } }),
    build: { buildEnvironment: "V3", builder: "RAILPACK" },
    replicas: { "us-east4-eqdc4a": 3 },
    deploy: { numReplicas: 3, restartPolicyType: "ALWAYS" },
    networking: { privateNetworkEndpoint: "pgbouncer", tcpProxies: { "5432": {} } },
  });
  const LucentPictor_ioT = service("Lucent-Pictor_ioT", {
    source: github("intruvurt/aivis", { branch: "main", checkSuites: false, rootDirectory: "." }),
    build: { buildCommand: "", buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "ops/docker/Dockerfile", nixpacksPlan: { providers: ["..."] } },
    start: "node server/startup/entry.mjs",
    healthcheck: "/api/live",
    healthcheckTimeout: 300,
    replicas: { "us-east4-eqdc4a": 1 },
    domains: [{ domain: "api.aivis.biz", port: 3001 }],
    networking: { privateNetworkEndpoint: "aivis" },
  });
  const PythonCitationService = service("Python-Citation-Service", {
    source: github("intruvurt/aivis", { branch: "main", checkSuites: false }),
    build: { buildCommand: "", buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "python/Dockerfile" },
    healthcheck: "/health",
    healthcheckTimeout: 300,
    replicas: { "us-east4-eqdc4a": 1 },
    networking: { privateNetworkEndpoint: "python-citation-service" },
  });
  // Nightly pg_dump to the S33S_store bucket (see ops/backup-cron/README.md).
  // Variables are unmanaged here; they are Railway reference variables set on the service.
  const DbBackupCron = service("db-backup-cron", {
    source: github("intruvurt/aivis", { branch: "main", checkSuites: false }),
    build: { builder: "DOCKERFILE", dockerfilePath: "ops/backup-cron/Dockerfile", watchPatterns: ["ops/backup-cron/**"] },
    replicas: { "us-east4-eqdc4a": 1 },
    deploy: { cronSchedule: "15 7 * * *", restartPolicyType: "NEVER" },
  });
  const AiVISCiteLedger = group("AiVIS Cite Ledger", [LucentPictor_ioT, PostgresWVe9, PythonCitationService, Redis, S33S_store, DbBackupCron]);

  return project("earnest-upliftment", {
    variables: { managed: false },
    resources: [PgBouncer, redisVolume, postgresVolumeOdyx, AiVISCiteLedger],
  });
});
