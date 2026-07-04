import { pool } from './postgresql.ts';
export class AuditService {
    /**
     * Create a new audit record
     */
    static async create(input) {
        const res = await pool.query(`INSERT INTO audits (user_id, url, status, created_at, updated_at)
       VALUES ($1, $2, 'pending', NOW(), NOW())
       RETURNING *`, [input.userId, input.url]);
        return res.rows[0];
    }
    /**
     * Get audit by ID
     */
    static async findById(id) {
        const res = await pool.query('SELECT * FROM audits WHERE id = $1', [id]);
        return res.rows[0] || null;
    }
    /**
     * Get audits for a user
     */
    static async findByUserId(userId, limit = 50) {
        const res = await pool.query(`SELECT * FROM audits 
       WHERE user_id = $1 
       ORDER BY created_at DESC 
       LIMIT $2`, [userId, limit]);
        return res.rows;
    }
    /**
     * Update audit status
     */
    static async updateStatus(id, status) {
        const res = await pool.query(`UPDATE audits SET status = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING *`, [status, id]);
        return res.rows[0] || null;
    }
    /**
     * Complete an audit with results
     */
    static async complete(id, results) {
        const res = await pool.query(`UPDATE audits SET 
        status = 'completed',
        overall_score = $1,
        category_scores = $2,
        visibility_status = $3,
        evidence = $4,
        processing_time_ms = $5,
        updated_at = NOW()
       WHERE id = $6
       RETURNING *`, [
            results.overallScore,
            results.categoryScores ? JSON.stringify(results.categoryScores) : null,
            results.visibilityStatus || null,
            results.evidence ? JSON.stringify(results.evidence) : null,
            results.processingTimeMs || null,
            id,
        ]);
        return res.rows[0] || null;
    }
    /**
     * Mark audit as failed
     */
    static async fail(id, errorMessage) {
        const res = await pool.query(`UPDATE audits SET 
        status = 'failed',
        error_message = $1,
        updated_at = NOW()
       WHERE id = $2
       RETURNING *`, [errorMessage, id]);
        return res.rows[0] || null;
    }
    /**
     * Get user's audit count for the current month
     */
    static async getMonthlyCount(userId) {
        const res = await pool.query(`SELECT COUNT(*) as count FROM audits 
       WHERE user_id = $1 
         AND created_at >= date_trunc('month', CURRENT_DATE)`, [userId]);
        return parseInt(res.rows[0]?.count || '0', 10);
    }
    /**
     * Check if user can create more audits this month
     */
    static async canCreateAudit(userId) {
        const [countRes, userRes] = await Promise.all([
            pool.query(`SELECT COUNT(*) as count FROM audits 
         WHERE user_id = $1 
           AND created_at >= date_trunc('month', CURRENT_DATE)`, [userId]),
            pool.query('SELECT audits_per_month FROM users WHERE id = $1', [userId]),
        ]);
        const count = parseInt(countRes.rows[0]?.count || '0', 10);
        const limit = userRes.rows[0]?.audits_per_month || 10;
        const remaining = Math.max(0, limit - count);
        return {
            allowed: limit === -1 || count < limit, // -1 means unlimited
            remaining: limit === -1 ? -1 : remaining,
            limit,
        };
    }
}
export default AuditService;
