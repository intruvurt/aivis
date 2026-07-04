import "dotenv/config";
export declare function signUserToken(payload: {
    userId: string;
    tier: string;
}): any;
export declare function verifyUserToken(token: string): {
    userId: string;
    tier: string;
    iat: number;
    exp: number;
};
export declare function decodeUserToken(token: string): {
    userId: string;
    tier: string;
    iat: number;
    exp: number;
} | null;
//# sourceMappingURL=jwt.d.ts.map