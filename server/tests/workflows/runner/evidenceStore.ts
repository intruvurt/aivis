import fs from 'fs';
import path from 'path';

const ARTIFACT_DIR = path.resolve(process.cwd(), 'server', 'tests', 'workflows', 'artifacts');

function ensureDir() {
    if (!fs.existsSync(ARTIFACT_DIR)) fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
}

export async function saveScreenshot(traceId: string, buffer: Buffer): Promise<string> {
    ensureDir();
    const filename = `${traceId}-screenshot-${Date.now()}.png`;
    const p = path.join(ARTIFACT_DIR, filename);
    await fs.promises.writeFile(p, buffer);
    return p;
}

export async function saveDomSnapshot(traceId: string, html: string): Promise<string> {
    ensureDir();
    const filename = `${traceId}-dom-${Date.now()}.html`;
    const p = path.join(ARTIFACT_DIR, filename);
    await fs.promises.writeFile(p, html, 'utf8');
    return p;
}

export async function saveNetworkLog(traceId: string, entries: any[]): Promise<string> {
    ensureDir();
    const filename = `${traceId}-network-${Date.now()}.json`;
    const p = path.join(ARTIFACT_DIR, filename);
    await fs.promises.writeFile(p, JSON.stringify(entries, null, 2), 'utf8');
    return p;
}

export default { saveScreenshot, saveDomSnapshot, saveNetworkLog };
