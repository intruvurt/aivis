import { PutBucketLifecycleConfigurationCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

interface ArtifactStoreConfig {
    endpoint: string;
    bucket: string;
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    publicBaseUrl: string;
}

function normalizeBaseUrl(value: string): string {
    return value.replace(/\/+$/, '');
}

function getArtifactStoreConfig(): ArtifactStoreConfig | null {
    const endpoint =
        process.env.AIVIS_ARTIFACTS_S3_ENDPOINT?.trim() ||
        process.env.AIVIS_S3_ENDPOINT?.trim() ||
        '';
    const bucket =
        process.env.AIVIS_ARTIFACTS_S3_BUCKET?.trim() ||
        process.env.AIVIS_S3_BUCKET?.trim() ||
        '';
    const accessKeyId =
        process.env.AIVIS_ARTIFACTS_S3_ACCESS_KEY_ID?.trim() ||
        process.env.AIVIS_S3_ACCESS_KEY_ID?.trim() ||
        '';
    const secretAccessKey =
        process.env.AIVIS_ARTIFACTS_S3_SECRET_ACCESS_KEY?.trim() ||
        process.env.AIVIS_S3_SECRET_ACCESS_KEY?.trim() ||
        '';
    const region =
        process.env.AIVIS_ARTIFACTS_S3_REGION?.trim() ||
        process.env.AIVIS_S3_REGION?.trim() ||
        'auto';

    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
        return null;
    }

    const publicBaseUrl = normalizeBaseUrl(
        process.env.AIVIS_ARTIFACTS_PUBLIC_BASE_URL?.trim()
        || process.env.AIVIS_S3_PUBLIC_BASE_URL?.trim()
        || `${normalizeBaseUrl(endpoint)}/${bucket}`,
    );

    return {
        endpoint,
        bucket,
        region,
        accessKeyId,
        secretAccessKey,
        publicBaseUrl,
    };
}

function buildS3Client(config: ArtifactStoreConfig): S3Client {
    return new S3Client({
        endpoint: config.endpoint,
        region: config.region,
        credentials: {
            accessKeyId: config.accessKeyId,
            secretAccessKey: config.secretAccessKey,
        },
        forcePathStyle: true,
    });
}

// Lifecycle rule is set once per process lifetime, not per upload.
let lifecycleApplied = false;

async function ensureLifecycleRule(client: S3Client, bucket: string): Promise<void> {
    if (lifecycleApplied) return;
    try {
        await client.send(new PutBucketLifecycleConfigurationCommand({
            Bucket: bucket,
            LifecycleConfiguration: {
                Rules: [{
                    ID: 'scorefix-screenshots-30d-expiry',
                    Status: 'Enabled',
                    Filter: { Prefix: 'scorefix-screenshots/' },
                    Expiration: { Days: 30 },
                }],
            },
        }));
        lifecycleApplied = true;
    } catch {
        // Non-fatal: some S3-compatible providers don't support lifecycle via API.
        // Set the rule manually in the bucket dashboard instead.
        lifecycleApplied = true;
    }
}

function extFromContentType(contentType: string): string {
    if (/jpeg|jpg/i.test(contentType)) return 'jpg';
    if (/webp/i.test(contentType)) return 'webp';
    if (/gif/i.test(contentType)) return 'gif';
    return 'png';
}

export async function persistRemoteScreenshot(params: {
    remoteUrl: string;
    jobId: string;
    stage: 'before' | 'after';
    targetUrl: string;
}): Promise<{ url: string } | null> {
    const config = getArtifactStoreConfig();
    if (!config) return null;

    const response = await fetch(params.remoteUrl);
    if (!response.ok) return null;

    const contentType = (response.headers.get('content-type') || 'image/png').toLowerCase();
    const extension = extFromContentType(contentType);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length) return null;

    const client = buildS3Client(config);
    await ensureLifecycleRule(client, config.bucket);

    const safeStage = params.stage === 'after' ? 'after' : 'before';
    const objectKey = `scorefix-screenshots/${params.jobId}/${safeStage}-${Date.now()}.${extension}`;

    await client.send(
        new PutObjectCommand({
            Bucket: config.bucket,
            Key: objectKey,
            Body: bytes,
            ContentType: contentType,
            Metadata: {
                job_id: params.jobId,
                target_url: params.targetUrl.slice(0, 512),
                stage: safeStage,
            },
        }),
    );

    return {
        url: `${config.publicBaseUrl}/${objectKey}`,
    };
}
