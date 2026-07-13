// Runtime export for tool credit costs — kept minimal and deterministic
export const TOOL_CREDIT_COSTS = Object.freeze({
    citation_query: {
        freeMonthly: {
            observer: 0,
            starter: 0,
            alignment: 5,
            signal: 20,
            scorefix: 10,
            agency: 50,
        },
        creditCost: 1,
    },
    reverse_engineer: {
        freeMonthly: {
            observer: 0,
            starter: 0,
            alignment: 3,
            signal: 10,
            scorefix: 5,
            agency: 20,
        },
        creditCost: 2,
    },
    mention_scan: {
        freeMonthly: {
            observer: 0,
            starter: 0,
            alignment: 3,
            signal: 10,
            scorefix: 5,
            agency: 20,
        },
        creditCost: 1,
    },
    competitor_scan: {
        freeMonthly: {
            observer: 0,
            starter: 0,
            alignment: 2,
            signal: 5,
            scorefix: 3,
            agency: 10,
        },
        creditCost: 2,
    },
    mention_juice: {
        freeMonthly: {
            observer: 0,
            starter: 0,
            alignment: 3,
            signal: 10,
            scorefix: 5,
            agency: 20,
        },
        creditCost: 1,
    },
} as const);

export default TOOL_CREDIT_COSTS;
