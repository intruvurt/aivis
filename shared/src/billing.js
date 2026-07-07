/* Billing and Stripe-related domain types shared across server and client */
export const WEBHOOK_EVENT_TYPES = {
    CHECKOUT_COMPLETED: "checkout.session.completed",
    SUBSCRIPTION_CREATED: "customer.subscription.created",
    SUBSCRIPTION_UPDATED: "customer.subscription.updated",
    SUBSCRIPTION_DELETED: "customer.subscription.deleted",
    INVOICE_PAID: "invoice.paid",
    PAYMENT_FAILED: "invoice.payment_failed",
};
export default {};
