# Navigation API Implementation Guide

## Overview

AIVIS.BIZ now uses the **WHATWG Navigation API** as a next-generation deterministic navigation orchestration layer.

This document explains the implementation, architecture decisions, and integration points.

## What Was Implemented

### 1. Core Navigation Orchestration (`client/src/navigation/`)

**navigationOrchestrator.ts**
- Central navigation event handler
- Abort controller registry for AI/evidence pipeline cancellation
- Navigation state management with `navigation.updateCurrentEntry()`
- Programmatic navigation with abort support
- Progressive enhancement with automatic fallback

**Key Features:**
- Intercepts all navigations with `navigation.addEventListener('navigate')`
- Provides AbortSignal to all route handlers
- Manages navigation state independently of React component lifecycle
- Falls back to `history.pushState()` when Navigation API unavailable

### 2. Route Registry (`routeRegistry.ts`)

**Purpose:** Central registry for route handlers with pattern matching

**Features:**
- Exact route matching (`/dashboard`)
- Pattern-based matching (`/audits/:id`)
- RegExp support for complex routes
- Parameter extraction

**Usage:**
```tsx
registerRoute('/audits/:id', async ({ url, signal, state }) => {
  const params = extractParams('/audits/:id', url.pathname);
  const auditId = params.id;

  // Load with abort signal
  const result = await loadAudit(auditId, { signal });
});
```

### 3. Route Guards (`routeGuards.ts`)

**Purpose:** Centralized navigation policy enforcement

**Built-in Guards:**
- Authentication check
- Tier-based access control (observer/starter/alignment/signal/agency/scorefix)
- Email verification requirements
- Workspace access validation

**Enforcement Points:**
- `/dashboard` - Requires starter+ tier
- `/aloe/*` - Requires scorefix or agency tier
- `/analytics` - Requires alignment+ tier
- `/billing` - Requires email verification

**Custom Guards:**
```tsx
registerGuard(async (url, context) => {
  if (url.pathname.startsWith('/admin')) {
    if (!context.auth.user?.isAdmin) {
      return {
        allowed: false,
        reason: 'admin_required',
        redirectTo: '/dashboard',
      };
    }
  }
  return { allowed: true };
});
```

### 4. View Transitions Manager (`transitionManager.ts`)

**Purpose:** Integrate View Transitions API for smooth SPA navigation

**Features:**
- Automatic view transitions on navigation
- Custom transition events (`aivis-navigation-start`, `aivis-navigation-complete`)
- Progressive enhancement (falls back when unsupported)
- Transition state tracking

**Browser Support:**
- Chrome/Edge 111+: ✅ Full support
- Safari: ❌ Not yet (graceful fallback)
- Firefox: ❌ Not yet (graceful fallback)

### 5. Navigation Telemetry (`navigationTelemetry.ts`)

**Purpose:** Enterprise-grade observability for navigation

**Tracked Events:**
- `navigate_start` - Navigation initiated
- `navigate_success` - Navigation completed
- `navigate_error` - Navigation failed
- `navigate_aborted` - Navigation cancelled
- `navigate_guard_blocked` - Route guard denied access
- `loader_start/success/error/aborted` - Data loading lifecycle

**Integrations:**
- PostHog event capture
- Sentry breadcrumbs for errors
- Custom analytics endpoint
- In-memory event buffer (last 1000 events)

**Analytics:**
```tsx
const analytics = getNavigationAnalytics();
// {
//   totalNavigations: 142,
//   successRate: 0.94,
//   averageLatency: 235,  // ms
//   abortRate: 0.03,
//   errorRate: 0.03,
//   guardBlockRate: 0.01
// }
```

### 6. Abort-Aware Loaders (`client/src/loaders/`)

**Purpose:** Navigation-aware data loading with automatic cancellation

**Critical for AI Systems:**
- AI generation cancels on navigation
- Evidence hydration cancels on navigation
- Citation scoring cancels on navigation
- Streaming stops safely

**Prevents:**
- Memory leaks
- Stale evidence injection
- Race conditions
- "Ghost state" (invalid UI commits)

**Loaders:**
- `createAbortAwareLoader` - Generic loader wrapper
- `loadEvidence` - Evidence hydration
- `loadAudit` - Audit data
- `loadCitationTest` - Citation tests
- `loadSiteCrawl` - Site crawl data
- `createStreamingLoader` - SSE/streaming responses
- `loadParallel` - Parallel resource loading

**Example:**
```tsx
const result = await loadEvidence(testId, { signal });

if (result.aborted) {
  // User navigated away - cleanup happened automatically
  return;
}

if (result.error) {
  // Handle error
  return;
}

// Use result.data
```

### 7. React Hooks

**useNavigation** - Navigation state and controls
```tsx
const { navigate, back, forward, state, isNavigating } = useNavigation();
```

**useAbortAwareLoader** - Abort-aware data loading
```tsx
const { data, loading, error, reload } = useAbortAwareLoader(
  async (signal) => fetch('/api/data', { signal }).then(r => r.json())
);
```

**useStreamingLoader** - Streaming data with abort support
```tsx
const { data, loading } = useStreamingLoader('/api/stream', {
  onChunk: (chunk) => console.log(chunk),
});
```

## Integration Points

### 1. Bootstrap (`client/src/main.tsx`)

```tsx
import { initializeNavigation } from './navigation';

// Initialize Navigation API orchestration
initializeNavigation();
```

The orchestrator:
- Checks browser support
- Registers event listeners
- Sets up telemetry
- Falls back gracefully if unsupported

### 2. Environment Configuration

Added to `client/src/config.ts`:
```tsx
export const OPENROUTE_SERVICE_KEY =
  (import.meta.env.VITE_OPENROUTE_SERVICE_KEY as string | undefined) || "";
```

Added to `.env.example`:
```bash
# OpenRoute Service (Optional - for navigation/SPA routing features)
OPENROUTE_SERVICE_KEY=
```

### 3. Existing Systems Integration

The Navigation API works **alongside** React Router:

- React Router handles route component rendering
- Navigation API handles navigation lifecycle, guards, and abort signals
- Both systems coordinate through the same URL changes
- No breaking changes to existing routes

## Architecture Decisions

### Progressive Enhancement First

The implementation is **progressive enhancement**:

1. If Navigation API supported → Use it
2. If not → Fall back to React Router + history API

This ensures:
- Works everywhere (including Firefox, older Safari)
- Takes advantage of modern browser features when available
- Zero disruption for unsupported browsers

### Hybrid Routing Model

We do **NOT** replace React Router. Instead:

```
Navigation API intercepts navigation
    ↓
Runs guards + handlers
    ↓
React Router renders components
```

This gives us:
- Deterministic navigation lifecycle
- Abort signal propagation
- Centralized guards
- Telemetry
- While keeping React Router's component system

### State Management

Navigation state is **NOT** React state:

```tsx
// DON'T - Couples navigation to React lifecycle
const [auditId, setAuditId] = useState(null);

// DO - Uses Navigation API state
updateNavigationState({ auditId: '123' });
```

Benefits:
- Survives component unmounts
- Auditable navigation chain
- Deterministic recovery
- Cross-tab safe

## Performance Considerations

### Abort Signal Propagation

Every fetch now receives an abort signal:

```tsx
// Old (memory leak risk)
fetch('/api/evidence')

// New (auto-cancelled on navigation)
fetch('/api/evidence', { signal })
```

This prevents:
- Unnecessary network traffic after navigation
- Memory leaks from pending promises
- State updates on unmounted components

### View Transitions

View Transitions are **opt-in per route**:

```tsx
// Wrap expensive renders
await withViewTransition(() => {
  setData(newData);
});
```

Browser does the heavy lifting - no JS animation overhead.

### Telemetry Overhead

Telemetry is **async and batched**:
- Events stored in-memory (circular buffer, max 1000)
- External tracking is fire-and-forget
- No blocking on telemetry failures

## Security Considerations

### Route Guards Enforce Access

Guards run **before** navigation completes:

```tsx
if (!context.auth.isAuthenticated) {
  return {
    allowed: false,
    redirectTo: '/auth',
  };
}
```

This prevents:
- Unauthorized access to protected routes
- Flash of protected content
- Client-side auth bypass

### Audit Trail

All navigation is tracked:

```tsx
trackNavigationEvent('navigate_guard_blocked', {
  url: url.href,
  reason: 'insufficient_tier',
  userId: context.auth.user?.id,
});
```

Provides:
- Security incident detection
- Access pattern analysis
- User flow replay for support

## Testing Strategy

### Unit Tests

Test each module independently:
- Route registry pattern matching
- Guard logic (auth, tier, verification)
- Abort signal propagation
- Telemetry event capture

### Integration Tests

Test the orchestration:
- Navigation lifecycle (start → guards → handler → complete)
- Abort on navigation (fetch cancellation)
- Fallback behavior (unsupported browsers)
- State persistence

### E2E Tests

Test real user flows:
- Protected route access (should redirect to login)
- Tier-restricted routes (should redirect to pricing)
- Navigation during async operations (should abort cleanly)

## Migration Guide

### For New Routes

1. Register route handler:
```tsx
registerRoute('/my-route', async ({ signal }) => {
  // Load data with abort support
});
```

2. Use abort-aware loader:
```tsx
const { data } = useAbortAwareLoader(
  async (signal) => fetch('/api/data', { signal }).then(r => r.json())
);
```

### For Existing Routes

No changes required! Navigation API works alongside existing routes.

**Optional enhancement:**
```tsx
// Before
useEffect(() => {
  fetch('/api/data').then(setData);
}, []);

// After (with abort support)
const { data } = useAbortAwareLoader(
  async (signal) => fetch('/api/data', { signal }).then(r => r.json())
);
```

## Monitoring & Debugging

### Development Console

```javascript
// View navigation analytics
window.__AIVIS_NAV_TELEMETRY.getAnalytics()

// View all events
window.__AIVIS_NAV_TELEMETRY.getEvents()

// Export for debugging
window.__AIVIS_NAV_TELEMETRY.export()
```

### Production Monitoring

- PostHog captures all navigation events
- Sentry tracks navigation errors
- Custom analytics endpoint receives navigation telemetry

### Key Metrics

Monitor:
- Navigation success rate (target: >95%)
- Average latency (target: <300ms)
- Abort rate (expected: 3-5% user-initiated)
- Guard block rate (monitor for auth issues)

## Future Enhancements

### Preloading
```tsx
navigation.preload('/dashboard');  // Speculatively load
```

### Navigation Timing API Integration
```tsx
performance.measure('route-load', startMark, endMark);
```

### Optimistic UI Updates
```tsx
event.intercept({
  async handler() {
    showOptimisticUI();
    await loadData();
    commitUI();
  },
});
```

## References

- [WHATWG Navigation API Spec](https://html.spec.whatwg.org/multipage/nav-history-apis.html#navigation-api)
- [MDN Navigation API Docs](https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API)
- [Baseline 2026 Status](https://web.dev/baseline/)

## Questions?

For implementation questions or issues:
1. Check `client/src/navigation/README.md`
2. Review examples in `client/src/navigation/examples/`
3. Open GitHub issue with reproduction
