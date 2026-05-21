export interface PaginationOptions {
    defaultLimit: number;
    maxLimit: number;
    defaultOffset?: number;
}

export interface ParsedPagination {
    limit: number;
    offset: number;
}

export function parseBoundedPagination(
    input: { limit?: unknown; offset?: unknown },
    options: PaginationOptions,
): ParsedPagination {
    const rawLimit = Number.parseInt(String(input.limit ?? options.defaultLimit), 10);
    const rawOffset = Number.parseInt(String(input.offset ?? options.defaultOffset ?? 0), 10);

    const limit = Math.max(
        1,
        Math.min(Number.isFinite(rawLimit) ? rawLimit : options.defaultLimit, options.maxLimit),
    );
    const offset = Math.max(Number.isFinite(rawOffset) ? rawOffset : options.defaultOffset ?? 0, 0);

    return {
        limit,
        offset,
    };
}
