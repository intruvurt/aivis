import { fileURLToPath } from 'node:url';
import path from 'node:path';

/**
 * Return the directory path for an ES module file using its `import.meta.url`.
 * Use like: `const __dirname = currentDir(import.meta.url);`
 */
export function currentDir(metaUrl: string): string {
    const filename = fileURLToPath(metaUrl);
    return path.dirname(filename);
}

export default currentDir;
