export const PRICING = {
    observer: { price: 0 },
    starter: { price: 29 },
    alignment: { price: 99 },
    signal: { price: 299 },
    agency: { price: 999 },
    scorefix: { price: 199 },
};

export function getPlanPrice(tier: string): number | null {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p: any = PRICING[tier as keyof typeof PRICING];
    return p ? p.price : null;
}

export default PRICING;
