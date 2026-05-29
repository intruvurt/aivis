/**
 * Route Registry
 *
 * Central registry for route handlers with abort signal support
 *
 * Handlers receive:
 * - url: Current URL object
 * - signal: AbortSignal for cancellation
 * - state: Navigation state object
 */

export interface RouteContext {
  url: URL;
  signal: AbortSignal;
  state: Record<string, any>;
}

export type RouteHandler = (ctx: RouteContext) => Promise<void>;

// Route pattern matching
interface RoutePattern {
  pattern: string | RegExp;
  handler: RouteHandler;
}

const exactRoutes = new Map<string, RouteHandler>();
const patternRoutes: RoutePattern[] = [];

/**
 * Register a route handler for an exact path
 */
export function registerRoute(path: string, handler: RouteHandler): void {
  exactRoutes.set(path, handler);
}

/**
 * Register a route handler with pattern matching
 * Supports RegExp for dynamic routes
 */
export function registerRoutePattern(
  pattern: string | RegExp,
  handler: RouteHandler
): void {
  patternRoutes.push({ pattern, handler });
}

/**
 * Get handler for a given path
 * Checks exact matches first, then patterns
 */
export function getRouteHandler(path: string): RouteHandler | null {
  // Check exact match first
  const exactHandler = exactRoutes.get(path);
  if (exactHandler) return exactHandler;

  // Check pattern matches
  for (const route of patternRoutes) {
    if (typeof route.pattern === 'string') {
      // Simple string pattern (could enhance with path-to-regexp)
      if (matchPath(route.pattern, path)) {
        return route.handler;
      }
    } else {
      // RegExp pattern
      if (route.pattern.test(path)) {
        return route.handler;
      }
    }
  }

  return null;
}

/**
 * Simple path pattern matcher
 * Supports :param style dynamic segments
 */
function matchPath(pattern: string, path: string): boolean {
  const patternParts = pattern.split('/').filter(Boolean);
  const pathParts = path.split('/').filter(Boolean);

  if (patternParts.length !== pathParts.length) {
    return false;
  }

  return patternParts.every((part, i) => {
    if (part.startsWith(':')) return true; // Dynamic segment
    return part === pathParts[i];
  });
}

/**
 * Extract params from path using pattern
 */
export function extractParams(
  pattern: string,
  path: string
): Record<string, string> {
  const params: Record<string, string> = {};
  const patternParts = pattern.split('/').filter(Boolean);
  const pathParts = path.split('/').filter(Boolean);

  patternParts.forEach((part, i) => {
    if (part.startsWith(':')) {
      const paramName = part.slice(1);
      params[paramName] = pathParts[i];
    }
  });

  return params;
}

/**
 * Clear all registered routes
 */
export function clearRoutes(): void {
  exactRoutes.clear();
  patternRoutes.length = 0;
}

/**
 * Get all registered routes for debugging
 */
export function getRegisteredRoutes(): {
  exact: string[];
  patterns: Array<string | RegExp>;
} {
  return {
    exact: Array.from(exactRoutes.keys()),
    patterns: patternRoutes.map((r) => r.pattern),
  };
}
