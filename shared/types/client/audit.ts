/* Client-safe audit types for use in the browser bundle.
 * Keep these deliberately lightweight and type-only to avoid pulling
 * any server runtime into the client bundle.
 */

export type AuditFinding = any; // shape used only for UI rendering; keep loose

export interface AuthorityPlatform {
    name?: string;
    url?: string;
}

export interface AuthorityCheckResult {
    platform?: AuthorityPlatform;
    score?: number;
    explanation?: string;
}

export interface AuthorityCheckResponse {
    success?: boolean;
    report?: AuthorityCheckResult[];
    details?: Record<string, any>;
}

export type Audit = any;

export default {} as const;
