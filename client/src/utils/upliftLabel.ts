/**
 * Display text for a measured citation uplift percentage.
 *
 * The edge-injection API returns null when no injected page has a measured
 * uplift yet. That used to render as "null%".
 */
export function formatUpliftPct(value: number | null | undefined): {
  text: string;
  measured: boolean;
  positive: boolean;
} {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { text: '–', measured: false, positive: false };
  }
  const rounded = Math.round(value);
  return {
    text: `${rounded > 0 ? '+' : ''}${rounded}%`,
    measured: true,
    positive: rounded > 0,
  };
}
