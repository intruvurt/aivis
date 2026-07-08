import type { CanonicalTier } from '../src/types.js';
type UserResponse = {
    id: string;
    email: string;
    tier: CanonicalTier;
    created_at?: string;
};
type AuthenticationResult = {
    id: string;
    email: string;
    tier: CanonicalTier;
} | null;
export declare class AuthService {
    /**
     * Register a new user with email and password
     *
     * @throws Error with code: 'VALIDATION' | 'EMAIL_EXISTS' | 'DATABASE_ERROR'
     */
    static registerUser({ email, password }: {
        email: string;
        password: string;
    }): Promise<UserResponse>;
    /**
     * Authenticate user with email and password
     * Implements rate limiting via login attempts tracking
     *
     * @returns User data if authenticated, null if invalid credentials
     * @throws Error if account is locked
     */
    static authenticate({ email, password }: {
        email: string;
        password: string;
    }): Promise<AuthenticationResult>;
    /**
     * Handle failed login attempt with rate limiting
     */
    private static handleFailedLogin;
    /**
     * Reset login attempts after successful authentication
     */
    private static resetLoginAttempts;
    /**
     * Constant-time delay to prevent timing attacks
     */
    private static constantTimeDelay;
    /**
     * Check if user exists by email
     */
    static userExists(email: string): Promise<boolean>;
    /**
     * Update user password with validation
     *
     * @throws Error with code: 'VALIDATION' | 'USER_NOT_FOUND' | 'DATABASE_ERROR'
     */
    static updatePassword({ email, newPassword, }: {
        email: string;
        newPassword: string;
    }): Promise<void>;
    /**
     * Get user by ID
     */
    static getUserById(userId: string): Promise<UserResponse | null>;
}
export { };
//# sourceMappingURL=authService.d.ts.map