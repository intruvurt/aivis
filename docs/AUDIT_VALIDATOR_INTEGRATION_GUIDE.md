# Audit Validator Integration Guide

This guide shows how to integrate audit response validators into the pipeline so malformed AI outputs are rejected before persistence.

## Option 1: Express route integration

Use strict mode to hard-reject invalid dimension contracts and lenient mode to accept with warnings.

```ts
import { Router, Request, Response } from "express";
import {
  parseAndValidateAuditResponse,
  validateAuditResponse,
  formatAuditResponseValidationReport,
  type AuditResponse,
} from "../services/auditResponseValidator.js";

const router = Router();

router.post(
  "/api/audits/responses/strict",
  async (req: Request, res: Response) => {
    try {
      const jsonString = JSON.stringify(req.body || {});
      const validatedResponse = await parseAndValidateAuditResponse(
        jsonString,
        true,
      );
      await persistAuditResponseToDB(validatedResponse);

      return res.status(200).json({
        success: true,
        message: "Audit response accepted and validated",
        url: validatedResponse.url,
        dimensionCount: validatedResponse.__validated_dimensions?.length,
      });
    } catch (error) {
      return res.status(422).json({
        error: "Audit response failed validation",
        message: error instanceof Error ? error.message : "Unknown error",
        hint: "Response must contain exactly ten scoring families (avs-v3) with canonical names and weights (18,14,12,10,10,8,8,8,6,6)",
      });
    }
  },
);

router.post(
  "/api/audits/responses/lenient",
  async (req: Request, res: Response) => {
    try {
      const jsonString = JSON.stringify(req.body || {});
      const response = await parseAndValidateAuditResponse(jsonString, false);
      await persistAuditResponseToDB(response);

      return res.status(200).json({
        success: true,
        message: "Audit response accepted (with validation warnings)",
        url: response.url,
        validatedDimensions: response.__validated_dimensions?.length ?? 0,
        warnings: response.__validated_dimensions
          ? []
          : ["Dimensions did not pass validation"],
      });
    } catch (error) {
      return res.status(500).json({
        error: "Failed to process audit response",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  },
);
```

## Option 2: Worker/background job integration

```ts
import {
  validateAuditResponse,
  formatAuditResponseValidationReport,
} from "../services/auditResponseValidator.js";

async function processAuditResponseJob(jobData: {
  responseJson: string;
  auditId: string;
}) {
  const validation = validateAuditResponse(JSON.parse(jobData.responseJson));

  if (!validation.valid) {
    console.error(
      `Audit response ${validation.auditUrl} failed validation:\n` +
        formatAuditResponseValidationReport(validation),
    );

    await queueAuditResponseForManualReview(jobData.auditId, validation);
    return;
  }

  const response = JSON.parse(jobData.responseJson);
  await persistAuditResponseToDB(response);
}
```

## Option 3: AI provider post-processing integration

```ts
import { callAIProvider } from "../services/aiProviders.js";
import { validateAuditResponseStrict } from "../services/auditResponseValidator.js";

async function runAuditWithValidation(auditId: string, prompt: string) {
  const aiResponse = await callAIProvider({
    provider: "openai",
    model: "gpt-5-nano",
    prompt,
    apiKey: process.env.OPENROUTER_API_KEY!,
  });

  const parsedResponse = JSON.parse(aiResponse);
  const validatedResponse = validateAuditResponseStrict(parsedResponse);
  await persistAuditResponseToDB(validatedResponse);
}
```

## Persistence helper example

```ts
import { getPool } from "../services/postgresql.js";

async function persistAuditResponseToDB(response: any) {
  const pool = getPool();
  await pool.query(
    `INSERT INTO audit_responses (url, visibility_score, cite_ledger_json, created_at)
     VALUES ($1, $2, $3, NOW())`,
    [
      response.url,
      response.visibility_score,
      JSON.stringify(response.cite_ledger),
    ],
  );
}
```

## Deterministic invariant

Before validator enforcement:

- AI output could drift in dimension count, names, and weights.

After validator enforcement:

- Response must contain exactly ten scoring families (avs-v3).
- Names must match canonical set.
- Weights must match canonical contract `(18,14,12,10,10,8,8,8,6,6)`.
- Legacy labels are hard-rejected.

Result: deterministic, reproducible citation-readiness audits.
