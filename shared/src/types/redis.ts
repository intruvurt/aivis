// Unified Redis client type used across shared modules.
// This file intentionally provides a superset of the lightweight Redis
// operations used by different modules (streams, hashes, key ops). Keeping
// a single shared type avoids duplicate-symbol re-export issues in barrels.
export interface RedisClient {
    // Stream APIs used by observability
    xadd?(key: string, id: string | '*', ...args: any[]): Promise<string>;
    xrange?(key: string, start: string, end: string): Promise<Array<[string, string[]]>>;

    // Hash APIs used by service availability tracking
    hset?(key: string, ...args: any[]): Promise<any>;
    hgetall?(key: string): Promise<Record<string, string>>;

    // Generic key operations
    del?(key: string): Promise<any>;
    expire?(key: string, seconds: number): Promise<any>;
    keys?(pattern: string): Promise<string[]>;
}

export default {};
