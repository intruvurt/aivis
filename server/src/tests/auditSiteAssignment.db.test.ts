/**
 * DB test for per-site audit assignment (patch 075).
 *
 * Runs only with SITE_SCOPE_TEST_DATABASE_URL set to a throwaway Postgres.
 * It deliberately does not use DATABASE_URL, which has pointed at production
 * in CI before. Everything happens in a temporary schema that is dropped.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { AUDIT_SITE_SCOPE_STATEMENTS, REASSIGN_AUDITS_FOR_SITE_SQL, urlInSiteDomainSql } from '../services/siteScopeSchema.js';
import { resolveSiteScope } from '../services/siteScope.js';

const DB_URL = String(process.env.SITE_SCOPE_TEST_DATABASE_URL || '').trim();
const schema = `site_scope_test_${Date.now()}`;

describe.skipIf(!DB_URL)('audit site assignment (Postgres)', () => {
  let client: pg.Client;
  const ids = {
    alice: randomUUID(),
    bob: randomUUID(),
    wsA: randomUUID(),
    wsB: randomUUID(),
  };

  async function insertAudit(userId: string, workspaceId: string | null, url: string): Promise<string | null> {
    const { rows } = await client.query(
      `INSERT INTO audits (user_id, workspace_id, url) VALUES ($1, $2, $3) RETURNING site_id`,
      [userId, workspaceId, url],
    );
    return rows[0].site_id;
  }

  async function addSite(workspaceId: string, domain: string): Promise<string> {
    const { rows } = await client.query(
      `INSERT INTO workspace_sites (workspace_id, domain) VALUES ($1, $2) RETURNING id`,
      [workspaceId, domain],
    );
    return rows[0].id;
  }

  beforeAll(async () => {
    client = new pg.Client({ connectionString: DB_URL });
    await client.connect();
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);
    await client.query(`CREATE TABLE users (id UUID PRIMARY KEY)`);
    await client.query(`CREATE TABLE workspaces (id UUID PRIMARY KEY)`);
    await client.query(`CREATE TABLE workspace_members (
      workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (workspace_id, user_id))`);
    await client.query(`CREATE TABLE workspace_sites (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      domain TEXT NOT NULL,
      label TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
      UNIQUE (workspace_id, domain))`);
    await client.query(`CREATE TABLE audits (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID REFERENCES users(id),
      workspace_id UUID REFERENCES workspaces(id),
      url TEXT NOT NULL,
      normalized_url TEXT,
      created_at TIMESTAMPTZ DEFAULT clock_timestamp())`);
    await client.query(`INSERT INTO users (id) VALUES ($1), ($2)`, [ids.alice, ids.bob]);
    await client.query(`INSERT INTO workspaces (id) VALUES ($1), ($2)`, [ids.wsA, ids.wsB]);
    await client.query(`INSERT INTO workspace_members (workspace_id, user_id) VALUES ($1, $2), ($3, $4)`, [
      ids.wsA, ids.alice, ids.wsB, ids.bob,
    ]);
    // Audits that exist before the patch, to prove the backfill.
    await client.query(`INSERT INTO audits (user_id, workspace_id, url) VALUES ($1, $2, 'https://www.Example.com/pricing')`, [
      ids.alice, ids.wsA,
    ]);
    await addSite(ids.wsA, 'example.com');
    for (const stmt of AUDIT_SITE_SCOPE_STATEMENTS) await client.query(stmt);
    // Idempotent: the boot migration may run the statements again.
    for (const stmt of AUDIT_SITE_SCOPE_STATEMENTS) await client.query(stmt);
  });

  afterAll(async () => {
    if (!client) return;
    await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await client.end();
  });

  it('normalises hosts the same way as normalizeSiteDomain', async () => {
    const cases: Array<[string, string | null]> = [
      ['https://www.Example.com/a?b#c', 'example.com'],
      ['http://shop.example.com:8080/x', 'shop.example.com'],
      ['example.com', 'example.com'],
      ['  HTTPS://EXAMPLE.COM  ', 'example.com'],
      ['', null],
    ];
    for (const [input, expected] of cases) {
      const { rows } = await client.query(`SELECT aivis_site_host($1) AS h`, [input]);
      expect(rows[0].h, input).toBe(expected);
    }
  });

  it('urlInSiteDomainSql matches a domain and its subdomains only', async () => {
    const cases: Array<[string, boolean]> = [
      ['https://example.com/x', true],
      ['https://www.blog.example.com/', true],
      ['https://notexample.com/', false],
      ['https://example.com.evil.io/', false],
    ];
    for (const [url, expected] of cases) {
      const { rows } = await client.query(`SELECT ${urlInSiteDomainSql('$1::text', '$2')} AS m`, [url, 'example.com']);
      expect(rows[0].m, url).toBe(expected);
    }
  });

  it('backfills audits that existed before the patch', async () => {
    const { rows } = await client.query(`SELECT site_id FROM audits WHERE url = 'https://www.Example.com/pricing'`);
    expect(rows[0].site_id).not.toBeNull();
  });

  it('assigns new audits to the matching site of their own workspace, including subdomains', async () => {
    const { rows } = await client.query(`SELECT id FROM workspace_sites WHERE workspace_id = $1 AND domain = 'example.com'`, [ids.wsA]);
    const site = rows[0].id;
    expect(await insertAudit(ids.alice, ids.wsA, 'https://example.com/')).toBe(site);
    expect(await insertAudit(ids.alice, ids.wsA, 'https://blog.example.com/post')).toBe(site);
    expect(await insertAudit(ids.alice, ids.wsA, 'https://notexample.com/')).toBeNull();
    expect(await insertAudit(ids.alice, ids.wsA, 'https://example.com.evil.io/')).toBeNull();
  });

  it("never assigns an audit to another workspace's site with the same domain", async () => {
    const bobSite = await addSite(ids.wsB, 'example.com');
    const aliceAudit = await insertAudit(ids.alice, ids.wsA, 'https://example.com/again');
    expect(aliceAudit).not.toBe(bobSite);
    expect(await insertAudit(ids.bob, ids.wsB, 'https://example.com/')).toBe(bobSite);
    // An audit with no workspace only matches sites of the user's own workspaces.
    const noWs = await insertAudit(ids.bob, null, 'https://example.com/x');
    expect(noWs).toBe(bobSite);
  });

  it('moves audits to a more specific site when it is added', async () => {
    await insertAudit(ids.alice, ids.wsA, 'https://shop.example.com/cart');
    const shop = await addSite(ids.wsA, 'shop.example.com');
    await client.query(REASSIGN_AUDITS_FOR_SITE_SQL, [shop]);
    const { rows } = await client.query(`SELECT site_id FROM audits WHERE url = 'https://shop.example.com/cart'`);
    expect(rows[0].site_id).toBe(shop);
    // Audits of the parent domain stay where they were.
    const parent = await client.query(`SELECT DISTINCT site_id FROM audits WHERE url = 'https://example.com/' AND workspace_id = $1`, [ids.wsA]);
    expect(parent.rows.map((r) => r.site_id)).not.toContain(shop);
  });

  it('clears site_id when a site is deleted', async () => {
    const tmp = await addSite(ids.wsA, 'temp-site.org');
    expect(await insertAudit(ids.alice, ids.wsA, 'https://temp-site.org/')).toBe(tmp);
    await client.query(`DELETE FROM workspace_sites WHERE id = $1`, [tmp]);
    const { rows } = await client.query(`SELECT site_id FROM audits WHERE url = 'https://temp-site.org/'`);
    expect(rows[0].site_id).toBeNull();
  });

  it('resolveSiteScope only returns sites of workspaces the user belongs to', async () => {
    const { rows } = await client.query(`SELECT id FROM workspace_sites WHERE workspace_id = $1 LIMIT 1`, [ids.wsB]);
    const bobSite = rows[0].id;
    await expect(resolveSiteScope(client, ids.bob, bobSite)).resolves.toMatchObject({ ok: true });
    await expect(resolveSiteScope(client, ids.alice, bobSite)).resolves.toMatchObject({ ok: false, status: 404 });
  });
});
