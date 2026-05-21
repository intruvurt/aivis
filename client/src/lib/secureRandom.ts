const UINT32_RANGE = 0x1_0000_0000;

function getWebCrypto(): Crypto {
    const cryptoApi = globalThis.crypto;
    if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
        return cryptoApi;
    }
    throw new Error('Web Crypto API is required for secure randomness.');
}

export function secureRandomFloat(): number {
    const values = new Uint32Array(1);
    getWebCrypto().getRandomValues(values);
    return values[0] / UINT32_RANGE;
}

export function secureRandomInt(maxExclusive: number): number {
    if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
        throw new Error('maxExclusive must be a positive integer.');
    }

    const cryptoApi = getWebCrypto();
    const values = new Uint32Array(1);
    const limit = UINT32_RANGE - (UINT32_RANGE % maxExclusive);

    do {
        cryptoApi.getRandomValues(values);
    } while (values[0] >= limit);

    return values[0] % maxExclusive;
}

export function secureRandomInRange(minInclusive: number, maxInclusive: number): number {
    if (!Number.isInteger(minInclusive) || !Number.isInteger(maxInclusive) || maxInclusive < minInclusive) {
        throw new Error('Range bounds must be integers with maxInclusive >= minInclusive.');
    }

    const span = maxInclusive - minInclusive + 1;
    return minInclusive + secureRandomInt(span);
}

export function secureRandomChoice<T>(items: readonly T[]): T {
    if (items.length === 0) {
        throw new Error('Cannot pick from an empty array.');
    }
    return items[secureRandomInt(items.length)];
}

export function secureRandomToken(bytes = 12): string {
    if (!Number.isInteger(bytes) || bytes <= 0) {
        throw new Error('bytes must be a positive integer.');
    }

    const raw = new Uint8Array(bytes);
    getWebCrypto().getRandomValues(raw);
    return Array.from(raw, (value) => value.toString(16).padStart(2, '0')).join('');
}

export function secureRandomBoolean(probability = 0.5): boolean {
    if (probability < 0 || probability > 1) {
        throw new Error('probability must be between 0 and 1.');
    }
    return secureRandomFloat() < probability;
}