/**
 * Audit Template Routes
 * 
 * API endpoints for the comprehensive audit template framework.
 * Integrates with existing citation testing infrastructure.
 */

import { Router } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { requireBillingFeature, requireAnyBillingFeature } from '../middleware/billingEntitlementGate.js';
import { usageGate } from '../middleware/usageGate.js';
import { incrementUsage } from '../middleware/incrementUsage.js';
import { generateAuditTemplate } from '../services/auditTemplateService.js';
import type { AuditTemplateInput } from '../services/auditTemplateService.js';

const router = Router();

// All audit template routes require authentication
router.use(authRequired);
router.use(workspaceRequired);

// Require Alignment tier or higher for audit template
const requireAlignmentOrHigher = requireAnyBillingFeature(['competitorRetrievalAnalysis', 'historicalScoreTracking']);

/**
 * POST /api/audit-template/generate
 * 
 * Generate a comprehensive audit template with query validation,
 * citation testing, and prioritized actions.
 * 
 * Request body: AuditTemplateInput
 * Response: AuditTemplateOutput
 */
router.post('/generate', requireAlignmentOrHigher, usageGate, incrementUsage, async (req, res) => {
    try {
        const input: AuditTemplateInput = req.body;

        // Validate required fields
        if (!input.target_entity || !input.target_domain) {
            return res.status(400).json({
                error: 'Missing required fields: target_entity and target_domain are required',
            });
        }

        if (!input.ai_answer_engines || input.ai_answer_engines.length === 0) {
            return res.status(400).json({
                error: 'At least one AI answer engine must be specified',
            });
        }

        if (!input.query_count || input.query_count < 1) {
            return res.status(400).json({
                error: 'query_count must be at least 1',
            });
        }

        // Get API key from environment
        const apiKey = process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '';
        if (!apiKey) {
            return res.status(500).json({
                error: 'API key not configured',
            });
        }

        // Generate audit template
        const output = await generateAuditTemplate(input, apiKey);

        return res.json(output);
    } catch (error) {
        console.error('[AuditTemplate] Error generating audit template:', error);
        return res.status(500).json({
            error: 'Failed to generate audit template',
            details: (error as Error).message,
        });
    }
});

/**
 * POST /api/audit-template/validate-query
 * 
 * Validate a single query against the 7-dimension scoring criteria.
 * 
 * Request body: { query: string, target_entity: string, target_domain: string, offerings_topics: string[], target_audience: string }
 * Response: { scores, confidence, status, notes }
 */
router.post('/validate-query', requireAlignmentOrHigher, async (req, res) => {
    try {
        const { query, target_entity, target_domain, offerings_topics, target_audience } = req.body;

        if (!query || !target_entity || !target_domain) {
            return res.status(400).json({
                error: 'Missing required fields: query, target_entity, and target_domain are required',
            });
        }

        // Import validateQuery function
        const { validateQuery } = await import('../services/auditTemplateService.js');
        const result = validateQuery(query, target_entity, target_domain, offerings_topics || [], target_audience || '');

        return res.json(result);
    } catch (error) {
        console.error('[AuditTemplate] Error validating query:', error);
        return res.status(500).json({
            error: 'Failed to validate query',
            details: (error as Error).message,
        });
    }
});

/**
 * POST /api/audit-template/classify-citation
 * 
 * Classify a citation test result into one of 6 categories.
 * 
 * Request body: { target_mentioned: boolean, target_cited: boolean, target_citation_url: string, competitors_cited: string[], response_capture: string }
 * Response: { classification: string }
 */
router.post('/classify-citation', requireAlignmentOrHigher, async (req, res) => {
    try {
        const { target_mentioned, target_cited, target_citation_url, competitors_cited, response_capture } = req.body;

        if (target_mentioned === undefined || target_cited === undefined) {
            return res.status(400).json({
                error: 'Missing required fields: target_mentioned and target_cited are required',
            });
        }

        // Import classifyCitation function
        const { classifyCitation } = await import('../services/auditTemplateService.js');
        const classification = classifyCitation(
            target_mentioned,
            target_cited,
            target_citation_url || '',
            competitors_cited || [],
            response_capture || '',
        );

        return res.json({ classification });
    } catch (error) {
        console.error('[AuditTemplate] Error classifying citation:', error);
        return res.status(500).json({
            error: 'Failed to classify citation',
            details: (error as Error).message,
        });
    }
});

/**
 * POST /api/audit-template/validate-claim-support
 * 
 * Validate claim support for confirmed citations.
 * 
 * Request body: { target_cited: boolean, target_citation_url: string, associated_claim: string, response_capture: string }
 * Response: { verdict, supporting_evidence, risk_flags }
 */
router.post('/validate-claim-support', requireAlignmentOrHigher, async (req, res) => {
    try {
        const { target_cited, target_citation_url, associated_claim, response_capture } = req.body;

        if (target_cited === undefined) {
            return res.status(400).json({
                error: 'Missing required field: target_cited is required',
            });
        }

        // Import validateClaimSupport function
        const { validateClaimSupport } = await import('../services/auditTemplateService.js');
        const result = validateClaimSupport(
            target_cited,
            target_citation_url || '',
            associated_claim || '',
            response_capture || '',
        );

        return res.json(result);
    } catch (error) {
        console.error('[AuditTemplate] Error validating claim support:', error);
        return res.status(500).json({
            error: 'Failed to validate claim support',
            details: (error as Error).message,
        });
    }
});

export default router;