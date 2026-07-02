/** Clamp a value within [min, max]. */
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Clamp a value to [0, 100]. */
export function clamp100(value: number): number {
  return Math.max(0, Math.min(100, value));
}

/** Clamp a value to [0, 1]. */
export function clamp1(value: number): number {
  return Math.max(0, Math.min(1, value));
}
