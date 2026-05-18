import { pool } from './postgresql.js';
import crypto from 'crypto';

const PROMPT_VERSION = 'ecom_human_strict_v1';

export async function connectStore(userId: string, payload: any) {
  const platform = String(payload.platform || '').toLowerCase();
  const storeUrl = String(payload.storeUrl || '').trim();
  if (!['shopify', 'woocommerce', 'etsy', 'api2cart'].includes(platform)) throw new Error('Unsupported platform');
  if (!/^https?:\/\//.test(storeUrl)) throw new Error('storeUrl must be http(s)');

  const { rows } = await pool.query(
    `INSERT INTO ecommerce_connections (user_id, platform, store_url, auth_payload, status)
     VALUES ($1,$2,$3,$4,'connected') RETURNING *`,
    [userId, platform, storeUrl, payload.authPayload || {}],
  );
  return rows[0];
}

export async function ingestCatalog(userId: string, connectionId: string, products: any[]) {
  if (!connectionId) throw new Error('connectionId required');
  const inserted: any[] = [];
  for (const p of products.slice(0, 2000)) {
    const sourceProductId = String(p.id || p.sku || crypto.randomUUID());
    const title = String(p.title || '').slice(0, 500);
    const description = String(p.description || '').slice(0, 20000);
    const url = String(p.url || '').slice(0, 2000);
    const meta = { variants: p.variants || [], images: p.images || [], reviews: p.reviews || [] };
    const { rows } = await pool.query(
      `INSERT INTO ecommerce_products
       (user_id, connection_id, source_product_id, title, description, product_url, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (user_id, connection_id, source_product_id)
       DO UPDATE SET title=EXCLUDED.title, description=EXCLUDED.description, product_url=EXCLUDED.product_url, metadata=EXCLUDED.metadata, updated_at=NOW()
       RETURNING *`,
      [userId, connectionId, sourceProductId, title, description, url, meta],
    );
    inserted.push(rows[0]);
  }
  return inserted;
}

export async function listProducts(userId: string, connectionId?: string) {
  const { rows } = connectionId
    ? await pool.query(`SELECT * FROM ecommerce_products WHERE user_id=$1 AND connection_id=$2 ORDER BY updated_at DESC LIMIT 500`, [userId, connectionId])
    : await pool.query(`SELECT * FROM ecommerce_products WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 500`, [userId]);
  return rows;
}

export async function createOptimization(userId: string, productId: string, input: any) {
  const scanId = String(input.scan_id || '').trim();
  if (!scanId) throw new Error('scan_id required for ledger traceability');
  const product = await pool.query(`SELECT * FROM ecommerce_products WHERE id=$1 AND user_id=$2`, [productId, userId]);
  if (!product.rows[0]) throw new Error('Product not found');

  const p = product.rows[0];
  const optimizedTitle = String(input.title || p.title).slice(0, 70);
  const optimizedDescription = String(input.description || p.description).slice(0, 5000);
  const bullets = Array.isArray(input.bullets) ? input.bullets.slice(0, 12) : [];

  const { rows } = await pool.query(
    `INSERT INTO ecommerce_product_optimizations
     (user_id, product_id, scan_id, prompt_version, before_payload, after_payload)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [
      userId,
      productId,
      scanId,
      PROMPT_VERSION,
      { title: p.title, description: p.description, metadata: p.metadata },
      { title: optimizedTitle, description: optimizedDescription, bullets },
    ],
  );
  return rows[0];
}

export async function publishOptimization(userId: string, productId: string, input: any) {
  const optimizationId = String(input.optimization_id || '').trim();
  if (!optimizationId) throw new Error('optimization_id required');
  const opt = await pool.query(`SELECT * FROM ecommerce_product_optimizations WHERE id=$1 AND user_id=$2 AND product_id=$3`, [optimizationId, userId, productId]);
  if (!opt.rows[0]) throw new Error('Optimization not found');

  const { rows } = await pool.query(
    `INSERT INTO ecommerce_publish_events (user_id, product_id, optimization_id, publish_target, status)
     VALUES ($1,$2,$3,$4,'queued') RETURNING *`,
    [userId, productId, optimizationId, String(input.publish_target || 'platform_api')],
  );
  return rows[0];
}
