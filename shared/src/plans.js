export const PRICING = {
    observer: { price: 0 },
    starter: { price: 29 },
    alignment: { price: 99 },
    signal: { price: 299 },
    agency: { price: 999 },
    scorefix: { price: 199 },
};
export function getPlanPrice(tier) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = PRICING[tier];
    return p ? p.price : null;
}
export default PRICING;
