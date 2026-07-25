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
};
//# sourceMappingURL=billing.js.map