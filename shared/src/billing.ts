/* Billing and Stripe-related domain types shared across server and client */

export type StripePricingMode = "freemium" | "subscription" | "payment" | null;

export type BillingPeriod = "monthly" | "yearly" | "one_time";

export type SubscriptionStatus =
    | "active"
    | "trialing"
    | "past_due"
    | "canceled"
    | "unknown";

export interface StripeTierConfig {
    name: string;
    mode: StripePricingMode;
    priceId: string | undefined;
    yearlyPriceId?: string | undefined;
    lookupKey: string | null;
    amountCents: number;
    yearlyAmountCents?: number;
    metadata: Record<string, any>;
}

export interface TierLimitsResult {
    auditsPerMonth: number;
    projectsMax: number;
}

export type LineItem = {
    price: string;
    quantity: number;
};

export interface CheckoutSessionOptions {
    payment_method_types: string[];
    mode: StripePricingMode;
    line_items: LineItem[];
    success_url: string;
    cancel_url: string;
    metadata: Record<string, any>;
    customer_email?: string;
    allow_promotion_codes?: boolean;
    subscription_data?: { metadata: Record<string, any> };
}

export interface CheckoutRequest {
    tierKey: string;
    userId?: string;
    customerEmail?: string;
    successUrl?: string;
    cancelUrl?: string;
    billingPeriod?: BillingPeriod;
}

export interface MetadataHashResult {
    metadata_hash: string;
    user_id?: string;
    tier: string;
    billing: string;
    [key: string]: any;
}

export const WEBHOOK_EVENT_TYPES = {
    CHECKOUT_COMPLETED: "checkout.session.completed",
    SUBSCRIPTION_CREATED: "customer.subscription.created",
    SUBSCRIPTION_UPDATED: "customer.subscription.updated",
    SUBSCRIPTION_DELETED: "customer.subscription.deleted",
    INVOICE_PAID: "invoice.paid",
    PAYMENT_FAILED: "invoice.payment_failed",
} as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[keyof typeof WEBHOOK_EVENT_TYPES];

export interface WebhookEventPayload {
    type: WebhookEventType;
    data: { object: Record<string, any> };
    timestamp: number;
}

export interface CheckoutSessionCompletedPayload extends WebhookEventPayload {
    type: "checkout.session.completed";
    data: {
        object: {
            id: string;
            customer_email?: string;
            customer?: string;
            metadata: Record<string, any>;
            subscription?: string;
            payment_intent?: string;
            status: string;
        };
    };
}

export interface SubscriptionEventPayload extends WebhookEventPayload {
    type:
    | "customer.subscription.created"
    | "customer.subscription.updated"
    | "customer.subscription.deleted";
    data: {
        object: {
            id: string;
            customer: string;
            status: string;
            current_period_start: number;
            current_period_end: number;
            metadata: Record<string, any>;
            items: { data: Array<{ price: { id: string; lookup_key?: string } }> };
        };
    };
}

export interface InvoiceEventPayload extends WebhookEventPayload {
    type: "invoice.paid" | "invoice.payment_failed";
    data: {
        object: {
            id: string;
            customer: string;
            subscription?: string;
            status: string;
            paid: boolean;
            amount_paid: number;
            metadata: Record<string, any>;
        };
    };
}

export default {};

// Runtime mapping of billing features to the minimum required plan.
// These values are conservative defaults and can be adjusted in source.
export const BILLING_FEATURE_REQUIRED_PLAN = {
    fullEvidence: 'starter',
    competitorTracking: 'starter',
    citationTracking: 'signal',
    history: 'starter',
    alerts: 'starter',
    fixVerification: 'alignment',
    apiAccess: 'alignment',
    whiteLabel: 'agency',
    scheduledRescans: 'starter',
    teamWorkspace: 'alignment',
    tripleCheck: 'alignment',
    autoFixPR: 'alignment',
    continuousLedgerRepair: 'scorefix',
    ledgerWatchMode: 'scorefix',
    evidenceDeltaTracking: 'scorefix',
} as const;
