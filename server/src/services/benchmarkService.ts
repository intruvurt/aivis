import { createHash } from 'crypto';
import { getPool } from './postgresql.js';
import { normalizeAuditResult } from './auditResultNormalization.js';

const IMPROVEMENT_THRESHOLD = 10;

function hashUrl(url: string): string {
  return createHash('sha256')
    .update(url.trim().toLowerCase())
    .digest('hex');
}


/**
 * Lazy schema initialization
 */
let benchmarkSchemaInitPromise: Promise<void> | null = null;


async function ensureBenchmarkSchema(): Promise<void> {
  const pool = getPool();

  await pool.query(`
    CREATE EXTENSION IF NOT EXISTS pgcrypto;
  `);


  await pool.query(`
    CREATE TABLE IF NOT EXISTS score_improvements (

      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

      user_id UUID NOT NULL
        REFERENCES users(id)
        ON DELETE CASCADE,


      url_hash VARCHAR(64) NOT NULL,


      first_audit_id UUID NOT NULL
        REFERENCES audits(id)
        ON DELETE CASCADE,


      latest_audit_id UUID NOT NULL
        REFERENCES audits(id)
        ON DELETE CASCADE,


      score_before INTEGER NOT NULL,

      score_after INTEGER NOT NULL,

      delta INTEGER NOT NULL,


      audit_count INTEGER NOT NULL DEFAULT 2,


      reliability_drift_before NUMERIC(6,4)
        DEFAULT 0,


      reliability_drift_after NUMERIC(6,4)
        DEFAULT 0,


      evidence_count_before INTEGER
        DEFAULT 0,


      evidence_count_after INTEGER
        DEFAULT 0,


      normalized_from_legacy BOOLEAN
        DEFAULT FALSE,


      created_at TIMESTAMPTZ
        DEFAULT NOW(),


      updated_at TIMESTAMPTZ
        DEFAULT NOW(),


      UNIQUE(user_id,url_hash)

    );
  `);

  // The bootstrap schema creates score_improvements without these columns, and
  // CREATE TABLE IF NOT EXISTS never adds them, so every benchmark write and
  // /api/orgs/benchmarks failed with "column reliability_drift_before does not exist".
  await pool.query(`
    ALTER TABLE score_improvements
      ADD COLUMN IF NOT EXISTS reliability_drift_before NUMERIC(6,4) DEFAULT 0,
      ADD COLUMN IF NOT EXISTS reliability_drift_after NUMERIC(6,4) DEFAULT 0,
      ADD COLUMN IF NOT EXISTS evidence_count_before INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS evidence_count_after INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS normalized_from_legacy BOOLEAN DEFAULT FALSE;
  `);


  await pool.query(`
    CREATE INDEX IF NOT EXISTS
    idx_score_improvements_delta
    ON score_improvements(delta DESC);
  `);


  await pool.query(`
    CREATE INDEX IF NOT EXISTS
    idx_score_improvements_created
    ON score_improvements(created_at DESC);
  `);
}



function isSchemaError(err: unknown): boolean {

  const e = err as any;

  return (
    e?.code === '42P01' ||
    e?.code === '42703' ||
    String(e?.message)
      .toLowerCase()
      .includes('score_improvements')
  );
}



async function withBenchmarkSchema<T>(
  fn: () => Promise<T>
): Promise<T> {

  try {

    return await fn();

  } catch (err) {


    if (!isSchemaError(err)) {
      throw err;
    }


    if (!benchmarkSchemaInitPromise) {

      benchmarkSchemaInitPromise =
        ensureBenchmarkSchema()
          .catch(error => {

            benchmarkSchemaInitPromise = null;

            throw error;

          });

    }


    await benchmarkSchemaInitPromise;


    return fn();

  }

}




export async function trackScoreImprovement(
  userId: string,
  url: string,
  latestAuditId: string,
  latestScore: number
): Promise<void> {


  const pool = getPool();

  const urlHash = hashUrl(url);



  await withBenchmarkSchema(async () => {


    const history =
      await pool.query(
        `
      SELECT
        id,
        visibility_score,
        result,
        created_at

      FROM audits

      WHERE user_id=$1
      AND url=$2

      ORDER BY created_at ASC

      `,
        [
          userId,
          url
        ]);



    if (history.rows.length < 2) {
      return;
    }



    const firstAudit =
      history.rows[0];



    const latestAudit =
      history.rows.find(
        a => String(a.id) === String(latestAuditId)
      )
      ??
      history.rows.at(-1);



    if (!latestAudit) {
      return;
    }



    const before =
      Number(firstAudit.visibility_score ?? 0);


    const after =
      Number(latestScore ?? 0);



    const delta =
      after - before;



    if (delta < IMPROVEMENT_THRESHOLD) {

      return;

    }



    const firstNormalized =
      normalizeAuditResult(
        firstAudit.result
      );


    const latestNormalized =
      normalizeAuditResult(
        latestAudit.result
      );



    await pool.query(
      `
      INSERT INTO score_improvements
      (

        user_id,

        url_hash,

        first_audit_id,

        latest_audit_id,


        score_before,

        score_after,

        delta,


        audit_count,


        reliability_drift_before,

        reliability_drift_after,


        evidence_count_before,

        evidence_count_after,


        normalized_from_legacy,


        updated_at

      )

      VALUES

      (

        $1,$2,$3,$4,

        $5,$6,$7,

        $8,

        $9,$10,

        $11,$12,

        $13,

        NOW()

      )


      ON CONFLICT(user_id,url_hash)

      DO UPDATE SET


        latest_audit_id =
          EXCLUDED.latest_audit_id,


        score_after =
          EXCLUDED.score_after,


        delta =
          EXCLUDED.delta,


        audit_count =
          EXCLUDED.audit_count,


        reliability_drift_before =
          EXCLUDED.reliability_drift_before,


        reliability_drift_after =
          EXCLUDED.reliability_drift_after,


        evidence_count_before =
          EXCLUDED.evidence_count_before,


        evidence_count_after =
          EXCLUDED.evidence_count_after,


        normalized_from_legacy =
          EXCLUDED.normalized_from_legacy,


        updated_at =
          NOW()

      `,


      [

        userId,

        urlHash,


        firstAudit.id,

        latestAudit.id,


        before,

        after,

        delta,


        history.rows.length,


        firstNormalized.reliabilityDrift ?? 0,

        latestNormalized.reliabilityDrift ?? 0,


        firstNormalized.evidenceCount ?? 0,

        latestNormalized.evidenceCount ?? 0,


        Boolean(
          firstNormalized.normalizedFromLegacy ||
          latestNormalized.normalizedFromLegacy
        )

      ]

    );


  });

}





export interface PublicBenchmarkData {


  total_improved: number;

  avg_improvement: number;

  max_improvement: number;

  median_improvement: number;


  distribution: {
    range: string;
    count: number;
  }[];



  top_deltas: {

    score_before: number;

    score_after: number;

    delta: number;

    audit_count: number;


    reliability_drift_before: number;

    reliability_drift_after: number;


    evidence_count_before: number;

    evidence_count_after: number;


    normalized_from_legacy: boolean;


  }[];


  generated_at: string;

}





export async function getPublicBenchmarkData()
  : Promise<PublicBenchmarkData> {


  const empty: PublicBenchmarkData = {

    total_improved: 0,

    avg_improvement: 0,

    max_improvement: 0,

    median_improvement: 0,

    distribution: [],

    top_deltas: [],

    generated_at: new Date().toISOString()

  };



  try {


    return await withBenchmarkSchema(async () => {


      const pool = getPool();



      const stats =
        await pool.query(`

SELECT

COUNT(*)::int total,

COALESCE(
AVG(delta),
0
)::int avg_delta,


COALESCE(
MAX(delta),
0
)::int max_delta,


COALESCE(

PERCENTILE_CONT(0.5)
WITHIN GROUP
(
ORDER BY delta
),

0

)::int median_delta


FROM score_improvements

WHERE delta >= 10

`);




      const distribution =
        await pool.query(`

SELECT


CASE

WHEN delta BETWEEN 10 AND 19
THEN '10-19'


WHEN delta BETWEEN 20 AND 29
THEN '20-29'


WHEN delta BETWEEN 30 AND 39
THEN '30-39'


WHEN delta BETWEEN 40 AND 49
THEN '40-49'


ELSE '50+'

END range,


COUNT(*)::int count



FROM score_improvements


WHERE delta>=10


GROUP BY 1


ORDER BY MIN(delta)

`);




      const top =
        await pool.query(`


SELECT

score_before,

score_after,

delta,

audit_count,


COALESCE(
reliability_drift_before,
0
)::float reliability_drift_before,


COALESCE(
reliability_drift_after,
0
)::float reliability_drift_after,


COALESCE(
evidence_count_before,
0
)::int evidence_count_before,


COALESCE(
evidence_count_after,
0
)::int evidence_count_after,


COALESCE(
normalized_from_legacy,
false
) normalized_from_legacy


FROM score_improvements


WHERE delta>=10


ORDER BY delta DESC


LIMIT 12


`);




      const s = stats.rows[0] ?? {};



      return {


        total_improved: Number(s.total ?? 0),

        avg_improvement: Number(s.avg_delta ?? 0),

        max_improvement: Number(s.max_delta ?? 0),

        median_improvement: Number(s.median_delta ?? 0),



        distribution:
          distribution.rows.map(r => ({

            range: String(r.range),

            count: Number(r.count)

          })),



        top_deltas:
          top.rows.map(r => ({

            score_before: Number(r.score_before),

            score_after: Number(r.score_after),

            delta: Number(r.delta),

            audit_count: Number(r.audit_count),


            reliability_drift_before:
              Number(r.reliability_drift_before),


            reliability_drift_after:
              Number(r.reliability_drift_after),


            evidence_count_before:
              Number(r.evidence_count_before),


            evidence_count_after:
              Number(r.evidence_count_after),


            normalized_from_legacy:
              Boolean(r.normalized_from_legacy)

          })),



        generated_at:
          new Date().toISOString()


      };


    });


  }

  catch (err: any) {

    console.warn(
      '[benchmarkService] benchmark failed:',
      err?.message
    );


    return empty;

  }


}