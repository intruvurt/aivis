import "dotenv/config";
import type { Pool, PoolClient } from 'pg';
export declare const dbConfigured: boolean;
export declare function getPool(): Pool;
/**
 * Run database migrations on startup (idempotent)
 */
export declare function runMigrations(): Promise<void>;
/**
 * Exported Pool instance-like proxy for legacy imports.
 * Usage: pool.query(...), pool.connect()
 */
export declare const pool: Pool;
export declare function getConnection(): Promise<PoolClient>;
export declare function executeTransaction<T>(callback: (client: PoolClient) => Promise<T>): Promise<T>;
export declare function healthCheck(): Promise<boolean>;
export declare function closePool(): Promise<void>;
//# sourceMappingURL=postgresql.d.ts.map