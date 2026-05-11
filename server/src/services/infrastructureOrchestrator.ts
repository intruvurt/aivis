import { getRedis } from '../infra/redis.js';

export interface StreamGroupTopology {
  streamKey: string;
  groupName: string;
}

export interface InfrastructureBootstrapOptions {
  streamGroups?: StreamGroupTopology[];
}

async function ensureStreamGroup(streamKey: string, groupName: string): Promise<void> {
  const redis = getRedis();
  if (!redis) return;

  try {
    await redis.xgroup('CREATE', streamKey, groupName, '$', 'MKSTREAM');
    console.log(`[infra-orchestrator] stream-group created ${streamKey}/${groupName}`);
  } catch (err: unknown) {
    const message = (err as { message?: string })?.message || String(err);
    if (message.includes('BUSYGROUP')) {
      return;
    }
    throw err;
  }
}

async function verifyRedisHealth(): Promise<void> {
  const redis = getRedis();
  if (!redis) {
    console.log('[infra-orchestrator] Redis unavailable; topology bootstrap skipped');
    return;
  }

  const pong = await redis.ping();
  if (String(pong).toUpperCase() !== 'PONG') {
    throw new Error(`unexpected Redis ping response: ${pong}`);
  }
}

/**
 * Infrastructure bootstrap ordering gate.
 *
 * Order:
 * 1) Redis health verification
 * 2) Stream/group creation (atomic-ish: serialized per process)
 * 3) Topology verification pass
 */
export async function bootstrapInfrastructureOrchestrator(
  options: InfrastructureBootstrapOptions = {},
): Promise<void> {
  const groups = Array.isArray(options.streamGroups) ? options.streamGroups : [];

  console.log('[infra-orchestrator] bootstrap start');
  await verifyRedisHealth();

  if (groups.length > 0) {
    for (const group of groups) {
      await ensureStreamGroup(group.streamKey, group.groupName);
    }

    // Verification pass ensures groups are queryable before workers boot.
    const redis = getRedis();
    if (redis) {
      for (const group of groups) {
        const info = await redis.xinfo('GROUPS', group.streamKey).catch(() => [] as unknown[]);
        const hasGroup = Array.isArray(info) && info.some((entry: unknown) => {
          if (!Array.isArray(entry)) return false;
          const nameIndex = entry.findIndex((v) => v === 'name');
          if (nameIndex >= 0) return entry[nameIndex + 1] === group.groupName;
          return entry[1] === group.groupName;
        });
        if (!hasGroup) {
          throw new Error(`stream group verification failed for ${group.streamKey}/${group.groupName}`);
        }
      }
    }
  }

  console.log('[infra-orchestrator] bootstrap complete');
}
