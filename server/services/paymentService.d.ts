import type { PoolClient } from "pg";
export type PaymentStatus = "pending" | "completed" | "failed" | "refunded" | "canceled";
export type SubscriptionStatus = "active" | "canceled" | "past_due" | "incomplete" | "trialing" | "unpaid";
export interface Payment {
    id: string;
    user_id: string;
    tier: string;
    method: string;
    status: PaymentStatus;
    stripe_session_id?: string;
    stripe_customer_id?: string;
    stripe_subscription_id?: string;
    stripe_price_id?: string;
    amount_cents: number;
    currency: string;
    subscription_status?: SubscriptionStatus;
    current_period_end?: Date;
    metadata?: Record<string, unknown>;
    created_at: Date;
    updated_at: Date;
}
export interface CreatePaymentInput {
    userId: string;
    tier: string;
    method: string;
    status: PaymentStatus;
    stripeSessionId?: string;
    stripePriceId?: string;
    amountCents: number;
    currency?: string;
    metadata?: Record<string, unknown>;
}
export declare class PaymentService {
    static create(input: CreatePaymentInput): Promise<Payment>;
    static findBySessionId(sessionId: string): Promise<Payment | null>;
    static findWithCustomerId(userId: string): Promise<Payment | null>;
    static updateBySessionId(sessionId: string, updates: Partial<Payment>): Promise<Payment | null>;
    static updateBySubscriptionId(subscriptionId: string, updates: Partial<Payment>): Promise<Payment | null>;
    static getUserSubscription(userId: string): Promise<Payment | null>;
    static inTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T>;
}
export default PaymentService;
//# sourceMappingURL=paymentService.d.ts.map