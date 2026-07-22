import { createHash } from 'crypto';

export interface MerkleLeafData {
    id: string;
    finding: string;
    evidence: any;
    timestamp: string;
    version: string;
    hash?: string;
}

export class MerkleTree {
    leaves: MerkleLeafData[] = [];
    private levels: string[][] = [];

    addLeaf(data: Omit<MerkleLeafData, 'hash'>) {
        const content = JSON.stringify({ id: data.id, finding: data.finding, evidence: data.evidence, timestamp: data.timestamp, version: data.version });
        const hash = createHash('sha256').update(content).digest('hex');
        this.leaves.push({ ...data, hash });
    }

    build(): string {
        if (this.leaves.length === 0) return '';
        // deterministic order: sort by leaf id
        this.leaves.sort((a, b) => a.id.localeCompare(b.id));
        let current = this.leaves.map(l => l.hash as string);
        this.levels = [current.slice()];
        while (current.length > 1) {
            const next: string[] = [];
            for (let i = 0; i < current.length; i += 2) {
                const left = current[i];
                const right = i + 1 < current.length ? current[i + 1] : left;
                const combined = createHash('sha256').update(left + right).digest('hex');
                next.push(combined);
            }
            current = next;
            this.levels.unshift(current.slice());
        }
        return current[0] || '';
    }

    getRoot(): string {
        return (this.levels.length > 0 && this.levels[this.levels.length - 1] && this.levels[this.levels.length - 1][0]) || (this.leaves[0] && this.leaves[0].hash) || '';
    }

    // generate proof for a leaf by id: returns sibling hashes from leaf up to root
    generateProof(leafId: string): string[] {
        const idx = this.leaves.findIndex(l => l.id === leafId);
        if (idx === -1) return [];
        // rebuild levels if necessary
        const proofs: string[] = [];
        let index = idx;
        // initial level hashes
        let levelHashes = this.levels[0] || this.leaves.map(l => l.hash as string);
        for (let lvl = 0; lvl < this.levels.length; lvl++) {
            const siblingIndex = index % 2 === 0 ? index + 1 : index - 1;
            if (siblingIndex < levelHashes.length) proofs.push(levelHashes[siblingIndex]);
            index = Math.floor(index / 2);
            levelHashes = this.levels[lvl + 1] || [];
        }
        return proofs;
    }
}

export default MerkleTree;
