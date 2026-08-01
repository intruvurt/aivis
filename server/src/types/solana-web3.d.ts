declare module '@solana/web3.js' {
    export class PublicKey {
        constructor(value: string);
        toBase58(): string;
    }

    export class Connection {
        constructor(endpoint: string, commitment?: string);
        getParsedTransaction(
            signature: string,
            options?: {
                commitment?: string;
                maxSupportedTransactionVersion?: number;
            },
        ): Promise<{
            meta?: {
                err?: unknown;
                preTokenBalances?: Array<{
                    owner?: string;
                    mint: string;
                    uiTokenAmount: { amount: string };
                }>;
                postTokenBalances?: Array<{
                    owner?: string;
                    mint: string;
                    uiTokenAmount: { amount: string };
                }>;
                innerInstructions?: Array<{
                    instructions?: Array<{
                        program?: string;
                        programId?: { toBase58?: () => string } | string;
                        parsed?: unknown;
                    }>;
                }>;
            };
            transaction?: {
                message?: {
                    instructions?: Array<{
                        program?: string;
                        programId?: { toBase58?: () => string } | string;
                        parsed?: unknown;
                    }>;
                };
            };
        } | null>;
    }
}