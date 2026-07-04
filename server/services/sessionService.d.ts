type CreateSessionInput = {
    userId: string;
    expiresAt: Date;
    userAgent?: string | null;
    ipAddress?: string | null;
};
type ValidationResult = {
    userId: string;
    expiresAt: Date;
    createdAt: Date;
} | null;
export declare class SessionService {
    private static ensureTable;
    static createSession(input: CreateSessionInput): Promise<string>;
    static validateSession(sessionToken: string): Promise<string | null>;
    static getSession(sessionToken: string): Promise<ValidationResult>;
    static invalidateAllSessions(userId: string): Promise<number>;
    static invalidateSession(sessionToken: string): Promise<boolean>;
    static cleanupExpiredSessions(): Promise<number>;
    static createSessionForHours(userId: string, hours?: number, userAgent?: string | null, ipAddress?: string | null): Promise<string>;
}
export default SessionService;
//# sourceMappingURL=sessionService.d.ts.map