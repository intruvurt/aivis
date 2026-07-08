import { pool } from "./postgresql.js";
async function executeTransaction(fn) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const result = await fn(client);
        await client.query("COMMIT");
        return result;
    }
    catch (error) {
        await client.query("ROLLBACK");
        throw error;
    }
    finally {
        client.release();
    }
}
export class PaymentService {
    static async create(input) {
        const res = await pool.query(`INSERT INTO payments (
        user_id, tier, method, status, stripe_session_id,
        stripe_price_id, amount_cents, currency, metadata, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())
      RETURNING *`, [
            input.userId,
            input.tier,
            input.method,
            input.status,
            input.stripeSessionId || null,
            input.stripePriceId || null,
            input.amountCents,
            input.currency || "usd",
            input.metadata ? JSON.stringify(input.metadata) : null,
        ]);
        return res.rows[0];
    }
    static async findBySessionId(sessionId) {
        const res = await pool.query("SELECT * FROM payments WHERE stripe_session_id = $1", [sessionId]);
        return res.rows[0] || null;
    }
    static async findWithCustomerId(userId) {
        const res = await pool.query(`SELECT * FROM payments
       WHERE user_id = $1
         AND stripe_customer_id IS NOT NULL
         AND status = 'completed'
       ORDER BY created_at DESC
       LIMIT 1`, [userId]);
        return res.rows[0] || null;
    }
    static async updateBySessionId(sessionId, updates) {
        const setClause = [];
        const values = [];
        let paramIndex = 1;
        if (updates.status !== undefined) {
            setClause.push(`status = $${paramIndex++}`);
            values.push(updates.status);
        }
        if (updates.stripe_customer_id !== undefined) {
            setClause.push(`stripe_customer_id = $${paramIndex++}`);
            values.push(updates.stripe_customer_id);
        }
        if (updates.stripe_subscription_id !== undefined) {
            setClause.push(`stripe_subscription_id = $${paramIndex++}`);
            values.push(updates.stripe_subscription_id);
        }
        if (updates.subscription_status !== undefined) {
            setClause.push(`subscription_status = $${paramIndex++}`);
            values.push(updates.subscription_status);
        }
        if (updates.current_period_end !== undefined) {
            setClause.push(`current_period_end = $${paramIndex++}`);
            values.push(updates.current_period_end);
        }
        if (updates.metadata !== undefined) {
            setClause.push(`metadata = $${paramIndex++}`);
            values.push(JSON.stringify(updates.metadata));
        }
        setClause.push("updated_at = NOW()");
        values.push(sessionId);
        const res = await pool.query(`UPDATE payments SET ${setClause.join(", ")}
       WHERE stripe_session_id = $${paramIndex}
       RETURNING *`, values);
        return res.rows[0] || null;
    }
    static async updateBySubscriptionId(subscriptionId, updates) {
        const setClause = [];
        const values = [];
        let paramIndex = 1;
        if (updates.status !== undefined) {
            setClause.push(`status = $${paramIndex++}`);
            values.push(updates.status);
        }
        if (updates.subscription_status !== undefined) {
            setClause.push(`subscription_status = $${paramIndex++}`);
            values.push(updates.subscription_status);
        }
        if (updates.current_period_end !== undefined) {
            setClause.push(`current_period_end = $${paramIndex++}`);
            values.push(updates.current_period_end);
        }
        setClause.push("updated_at = NOW()");
        values.push(subscriptionId);
        const res = await pool.query(`UPDATE payments SET ${setClause.join(", ")}
       WHERE stripe_subscription_id = $${paramIndex}
       RETURNING *`, values);
        return res.rows[0] || null;
    }
    static async getUserSubscription(userId) {
        const res = await pool.query(`SELECT * FROM payments
       WHERE user_id = $1
         AND subscription_status IN ('active', 'trialing')
       ORDER BY created_at DESC
       LIMIT 1`, [userId]);
        return res.rows[0] || null;
    }
    static async inTransaction(fn) {
        return executeTransaction(fn);
    }
}
export default PaymentService;
