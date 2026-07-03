type HeadingEvidenceLike = {
    key?: string;
    status: string;
    value?: unknown;
};

function statusScore(status: string): number {
    return status === 'present' ? 100 : status === 'partial' ? 50 : 0;
}

function scoreFromHeadingItem(item: HeadingEvidenceLike): number {
    const value = item.value as { score?: number } | null | undefined;
    if (item.key === 'heading_hierarchy' && value && typeof value.score === 'number') {
        return Math.max(0, Math.min(100, value.score));
    }
    return statusScore(item.status);
}

export function deriveHeadingStructureScore(items: HeadingEvidenceLike[]): number {
    const headingItems = items.filter(
        (item) => item.key === 'heading_hierarchy' || item.key === 'h1_heading',
    );

    if (headingItems.length === 0) {
        return 0;
    }

    const total = headingItems.reduce((sum, item) => sum + scoreFromHeadingItem(item), 0);
    return total / headingItems.length;
}
