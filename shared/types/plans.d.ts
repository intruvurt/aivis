export interface PlanRecord {
    id: string;
    name: string;
    tier: string;
    monthlyLimit?: number;
    description?: string;
}
export declare const DEFAULT_PLANS: PlanRecord[];
export declare function planById(id: string): PlanRecord | undefined;
export declare function isValidTier(t: string): boolean;
//# sourceMappingURL=plans.d.ts.map