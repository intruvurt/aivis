export declare const EXTENSION_API_ROUTES: {
    readonly session: "/api/extension/session";
    readonly pageSnapshot: "/api/extension/page-snapshot";
    readonly startAudit: "/api/extension/start-audit";
    readonly watchUrl: "/api/extension/watch-url";
    readonly watchlist: "/api/extension/watchlist";
};
export interface ExtensionPageSignals {
    url: string;
    title?: string;
    metaDescription?: string;
    canonicalUrl?: string;
    h1Count?: number;
    schemaCount?: number;
    linkCount?: number;
}
//# sourceMappingURL=extension.d.ts.map