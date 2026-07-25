/* Root-level re-export of the unified Redis client type.
 * The canonical source lives at `src/types/redis.ts`. This file exists so
 * root-level modules (`auditObservability.ts`, `serviceAvailability.ts`)
 * can resolve `./types/redis.js` during the declaration emit pass.
 */
export type { RedisClient } from '../src/types/redis.js';
export default {};