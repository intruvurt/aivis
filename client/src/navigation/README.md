# WHATWG Navigation API Orchestration

Next-generation deterministic navigation orchestration layer for AIVIS.BIZ

## Overview

This implementation provides enterprise-grade SPA navigation with:

- **Modern SPA routing** - WHATWG Navigation API integration
- **Native browser history integration** - Seamless back/forward navigation
- **Async navigation lifecycle hooks** - Pre-navigation guards and data loading
- **Cancellable transitions** - Abort AI/evidence pipelines on navigation
- **Route interception** - Centralized navigation policy enforcement
- **Better loading states** - View Transitions API integration
- **Cleaner auditability** - Comprehensive telemetry and event tracking

## Why Navigation API?

The Navigation API is now **Baseline 2026** on MDN, meaning production-ready browser support.

For AIVIS.BIZ, this provides:

### Deterministic Navigation

- Predictable route transition lifecycle
- Immutable navigation state
- Auditable navigation chains
- Route-level telemetry

### AI/Evidence Pipeline Benefits

- **Automatic cancellation** - AI generation stops when user navigates away
- **No memory leaks** - Evidence hydration cleans up automatically
- **No race conditions** - Citation scoring aborts on navigation
- **No ghost state** - Invalid UI commits prevented
- **Safe streaming** - SSE/streaming responses cancel cleanly

### Enterprise Observability

- Route latency tracking
- Navigation failure chains
- User flow replay data
- Evidence hydration timing
- Aborted session metrics

## Architecture

```
Navigation API
    ↓
Navigation Orchestrator
    ↓
Route Guards + Registry
    ↓
Abort-Aware Loaders
    ↓
View Transitions
    ↓
AI/Evidence/Citation Systems
```

## File Structure

```
src/navigation/
├── navigationOrchestrator.ts  # Core orchestration
├── routeRegistry.ts            # Route handler registry
├── routeGuards.ts              # Auth & access control
├── transitionManager.ts        # View Transitions API
├── navigationTelemetry.ts      # Event tracking
└── index.ts                    # Public API

src/loaders/
├── abortAwareLoaders.ts        # Abort-aware data loading
└── index.ts                    # Public API

src/hooks/
├── useNavigation.ts            # React navigation hook
└── useAbortAwareLoader.ts      # React data loading hook
```

## Usage

### 1. Basic Navigation

```tsx
import { useNavigation } from '../hooks/useNavigation';

function MyComponent() {
  const { navigate, back, forward, state } = useNavigation();

  return (
    <div>
      <button onClick={() => navigate('/dashboard')}>Dashboard</button>
      <button onClick={back}>Back</button>
      <button onClick={forward}>Forward</button>
    </div>
  );
}
```

### 2. Register Route Handlers

```tsx
import { registerRoute } from '../navigation';
import { loadAudit } from '../loaders';

// Register a route with abort support
registerRoute('/audits/:id', async ({ url, signal, state }) => {
  const auditId = url.pathname.split('/')[2];

  // Load audit data with automatic cancellation
  const result = await loadAudit(auditId, { signal });

  if (result.aborted) {
    console.log('Navigation cancelled - audit load aborted');
    return;
  }

  if (result.error) {
    console.error('Failed to load audit:', result.error);
    return;
  }

  // Update UI with audit data
  // React Router will handle the actual component rendering
});
```

### 3. Abort-Aware Data Loading

```tsx
import { useAbortAwareLoader } from '../hooks/useAbortAwareLoader';

function AuditPage({ auditId }: { auditId: string }) {
  const { data, loading, error, reload } = useAbortAwareLoader(async (signal) => {
    const response = await fetch(`/api/audits/${auditId}`, { signal });
    return response.json();
  });

  if (loading) return <div>Loading...</div>;
  if (error) return <div>Error: {error.message}</div>;

  return <div>{/* Render audit data */}</div>;
}
```

### 4. Streaming AI Responses

```tsx
import { useStreamingLoader } from '../hooks/useAbortAwareLoader';

function AIChat() {
  const [chunks, setChunks] = useState([]);

  const { data, loading } = useStreamingLoader('/api/ai/stream', {
    onChunk: (chunk) => {
      setChunks((prev) => [...prev, chunk]);
    },
  });

  return (
    <div>
      {chunks.map((chunk, i) => (
        <div key={i}>{chunk.text}</div>
      ))}
    </div>
  );
}
```

### 5. Custom Route Guards

```tsx
import { registerGuard } from '../navigation';

// Add custom navigation guard
registerGuard(async (url, context) => {
  // Check custom permission
  if (url.pathname.startsWith('/admin')) {
    const isAdmin = context.auth.user?.role === 'admin';

    if (!isAdmin) {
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

### 6. Navigation State Management

```tsx
import { updateNavigationState, getCurrentNavigationState } from '../navigation';

// Store audit context in navigation state
updateNavigationState({
  auditId: '123',
  workspaceId: 'ws-456',
  evidenceSession: 'session-789',
});

// Retrieve later
const state = getCurrentNavigationState();
console.log(state.auditId); // '123'
```

### 7. View Transitions

```tsx
import { withViewTransition } from '../navigation';

// Wrap render with view transition
await withViewTransition(() => {
  // Update DOM
  setContent(newContent);
});
```

## Progressive Enhancement

The Navigation API automatically falls back to React Router when unsupported:

```tsx
import { supportsNavigationAPI } from '../navigation';

if (supportsNavigationAPI()) {
  console.log('Using Navigation API');
} else {
  console.log('Falling back to React Router');
}
```

## Telemetry & Debugging

### View Navigation Analytics

```tsx
import { getNavigationAnalytics } from '../navigation';

const analytics = getNavigationAnalytics();
console.log({
  totalNavigations: analytics.totalNavigations,
  successRate: analytics.successRate,
  averageLatency: analytics.averageLatency,
  abortRate: analytics.abortRate,
});
```

### Export Navigation Events

```tsx
import { exportNavigationEvents } from '../navigation';

// Export for debugging/support
const events = exportNavigationEvents();
console.log(events);
```

### Debug in Console

In development, the navigation telemetry API is exposed:

```javascript
// In browser console
window.__AIVIS_NAV_TELEMETRY.getAnalytics();
window.__AIVIS_NAV_TELEMETRY.getEvents();
window.__AIVIS_NAV_TELEMETRY.export();
```

## Best Practices

### DO:

- ✅ Use abort signals in all data fetching
- ✅ Register route guards for auth boundaries
- ✅ Track navigation events for analytics
- ✅ Use View Transitions for better UX
- ✅ Test progressive enhancement fallback

### DON'T:

- ❌ Directly mutate DOM from components during navigation
- ❌ Allow uncontrolled async fetches without abort signals
- ❌ Couple navigation to React component lifecycle
- ❌ Use opaque routing magic
- ❌ Ignore navigation errors silently

## Browser Support

| Browser      | Navigation API | View Transitions |
| ------------ | -------------- | ---------------- |
| Chrome 102+  | ✅             | ✅               |
| Edge 102+    | ✅             | ✅               |
| Safari 17.4+ | ✅             | ❌               |
| Firefox      | 🚧 In Progress | ❌               |

Progressive enhancement ensures the app works everywhere.

## Examples

See `client/src/navigation/examples/` for complete working examples:

- `basicNavigation.tsx` - Simple navigation
- `abortAwareLoading.tsx` - Cancellable data loading
- `streamingAI.tsx` - Streaming AI responses
- `routeGuards.tsx` - Custom guards
- `viewTransitions.tsx` - Animated transitions

## References

- [WHATWG Navigation API Spec](https://html.spec.whatwg.org/multipage/nav-history-apis.html#navigation-api)
- [MDN Navigation API](https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API)
- [View Transitions API](https://developer.mozilla.org/en-US/docs/Web/API/View_Transitions_API)

## Contributing

When adding new navigation features:

1. Update route guards in `routeGuards.ts`
2. Add telemetry tracking in handlers
3. Test abort behavior thoroughly
4. Document in this README
5. Add examples for common patterns
