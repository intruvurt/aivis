import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '../stores/settingsStore.js';

type WidgetIntent = 'analysis' | 'evidence' | 'research' | 'ops' | 'security' | 'platform';

type WidgetRoute = {
  to: string;
  label: string;
  intent: WidgetIntent;
};

const SURFACE_ROUTES: WidgetRoute[] = [
  { to: '/visibility-ledger', label: 'Visibility Ledger', intent: 'evidence' },
  { to: '/sonar-benchmark', label: 'Sonar Benchmark', intent: 'research' },
  { to: '/dataset', label: 'Dataset', intent: 'platform' },
  { to: '/glossary', label: 'Glossary', intent: 'research' },
  { to: '/white-paper', label: 'White Paper', intent: 'research' },
  { to: '/media-kit', label: 'Media Kit', intent: 'platform' },
  { to: '/security', label: 'Security', intent: 'security' },
  { to: '/methodology', label: 'Methodology', intent: 'evidence' },
  { to: '/cite-ledger', label: 'CITE LEDGER', intent: 'evidence' },
  { to: '/brag-methodology', label: 'BRAG', intent: 'evidence' },
  { to: '/compare', label: 'Compare', intent: 'research' },
  { to: '/competitive-landscape', label: 'Landscape', intent: 'research' },
  { to: '/api-docs', label: 'API Docs', intent: 'ops' },
  { to: '/app/workflow', label: 'Workflow', intent: 'ops' },
];

function inferIntent(pathname: string): WidgetIntent {
  if (pathname.startsWith('/app') || pathname.startsWith('/tools')) return 'ops';
  if (
    pathname.includes('ledger') ||
    pathname.includes('methodology') ||
    pathname.includes('citation') ||
    pathname.includes('evidence') ||
    pathname.includes('brag')
  ) {
    return 'evidence';
  }
  if (pathname.includes('security') || pathname.includes('compliance')) return 'security';
  if (
    pathname.includes('benchmark') ||
    pathname.includes('compare') ||
    pathname.includes('research')
  ) {
    return 'research';
  }
  if (
    pathname.includes('dataset') ||
    pathname.includes('integrations') ||
    pathname.includes('api')
  ) {
    return 'platform';
  }
  return 'analysis';
}

function buildIntentStats(intent: WidgetIntent) {
  switch (intent) {
    case 'evidence':
      return { confidence: 88, coverage: 76, urgency: 24 };
    case 'research':
      return { confidence: 73, coverage: 69, urgency: 31 };
    case 'ops':
      return { confidence: 84, coverage: 81, urgency: 18 };
    case 'security':
      return { confidence: 79, coverage: 71, urgency: 27 };
    case 'platform':
      return { confidence: 82, coverage: 74, urgency: 22 };
    default:
      return { confidence: 77, coverage: 67, urgency: 29 };
  }
}

const IDLE_FADE_MS = 3 * 60 * 1000;

export default function EvidenceWidgetsHub() {
  const location = useLocation();
  const {
    showEvidenceWidget,
    setShowEvidenceWidget,
    evidenceWidgetMode,
    setEvidenceWidgetMode,
    evidenceWidgetCanvasEnabled,
    setEvidenceWidgetCanvasEnabled,
    evidenceWidgetSticky,
    setEvidenceWidgetSticky,
    evidenceWidgetOpacityIdle,
    setEvidenceWidgetOpacityIdle,
    evidenceWidgetPosition,
    setEvidenceWidgetPosition,
  } = useSettingsStore(
    useShallow((s) => ({
      showEvidenceWidget: s.showEvidenceWidget,
      setShowEvidenceWidget: s.setShowEvidenceWidget,
      evidenceWidgetMode: s.evidenceWidgetMode,
      setEvidenceWidgetMode: s.setEvidenceWidgetMode,
      evidenceWidgetCanvasEnabled: s.evidenceWidgetCanvasEnabled,
      setEvidenceWidgetCanvasEnabled: s.setEvidenceWidgetCanvasEnabled,
      evidenceWidgetSticky: s.evidenceWidgetSticky,
      setEvidenceWidgetSticky: s.setEvidenceWidgetSticky,
      evidenceWidgetOpacityIdle: s.evidenceWidgetOpacityIdle,
      setEvidenceWidgetOpacityIdle: s.setEvidenceWidgetOpacityIdle,
      evidenceWidgetPosition: s.evidenceWidgetPosition,
      setEvidenceWidgetPosition: s.setEvidenceWidgetPosition,
    }))
  );

  const [open, setOpen] = useState(true);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [idle, setIdle] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isMobile, setIsMobile] = useState(
    typeof window !== 'undefined' && window.innerWidth < 640
  );
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);

  const inferredIntent = useMemo(() => inferIntent(location.pathname), [location.pathname]);
  const stats = useMemo(() => buildIntentStats(inferredIntent), [inferredIntent]);

  const visibleRoutes = useMemo(() => {
    if (evidenceWidgetMode === 'routes') return SURFACE_ROUTES;
    if (evidenceWidgetMode === 'evidence') {
      return SURFACE_ROUTES.filter(
        (r) => r.intent === 'evidence' || r.intent === 'security' || r.intent === 'ops'
      );
    }
    return SURFACE_ROUTES.filter(
      (r) => r.intent === inferredIntent || r.intent === 'evidence'
    ).slice(0, 10);
  }, [evidenceWidgetMode, inferredIntent]);

  useEffect(() => {
    if (!showEvidenceWidget) return;

    const setActive = () => {
      setIdle(false);
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => setIdle(true), IDLE_FADE_MS);
    };

    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'keydown',
      'pointerdown',
      'touchstart',
      'focus',
    ];
    events.forEach((evt) => window.addEventListener(evt, setActive, { passive: true }));
    setActive();

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, setActive));
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [showEvidenceWidget]);

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 640);
    };

    window.addEventListener('resize', handleResize, { passive: true });
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.altKey && e.shiftKey)) return;
      const key = e.key.toLowerCase();

      if (key === 'e') {
        e.preventDefault();
        setShowEvidenceWidget(!showEvidenceWidget);
        return;
      }

      if (!showEvidenceWidget) return;

      if (key === 'w') {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (key === 'p') {
        e.preventDefault();
        setPrefsOpen((v) => !v);
      } else if (key === '1') {
        e.preventDefault();
        setEvidenceWidgetMode('context');
      } else if (key === '2') {
        e.preventDefault();
        setEvidenceWidgetMode('evidence');
      } else if (key === '3') {
        e.preventDefault();
        setEvidenceWidgetMode('routes');
      } else if (key === 'arrowup') {
        e.preventDefault();
        setEvidenceWidgetPosition({
          x: evidenceWidgetPosition.x,
          y: Math.max(0, evidenceWidgetPosition.y - 20),
        });
      } else if (key === 'arrowdown') {
        e.preventDefault();
        setEvidenceWidgetPosition({
          x: evidenceWidgetPosition.x,
          y: evidenceWidgetPosition.y + 20,
        });
      } else if (key === 'arrowleft') {
        e.preventDefault();
        setEvidenceWidgetPosition({
          x: Math.max(0, evidenceWidgetPosition.x - 20),
          y: evidenceWidgetPosition.y,
        });
      } else if (key === 'arrowright') {
        e.preventDefault();
        setEvidenceWidgetPosition({
          x: evidenceWidgetPosition.x + 20,
          y: evidenceWidgetPosition.y,
        });
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    showEvidenceWidget,
    setShowEvidenceWidget,
    setEvidenceWidgetMode,
    evidenceWidgetPosition,
    setEvidenceWidgetPosition,
  ]);

  useEffect(() => {
    if (!evidenceWidgetCanvasEnabled || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#050b14';
    ctx.fillRect(0, 0, w, h);

    const values = [stats.confidence, stats.coverage, 100 - stats.urgency];
    const colors = ['#1de9b6', '#64b5f6', '#f9a825'];

    values.forEach((v, i) => {
      const barW = 42;
      const gap = 18;
      const x = 18 + i * (barW + gap);
      const maxH = h - 24;
      const barH = Math.max(8, Math.round((v / 100) * maxH));
      const y = h - barH - 8;
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      ctx.fillRect(x, 8, barW, maxH);
      ctx.fillStyle = colors[i];
      ctx.fillRect(x, y, barW, barH);
    });
  }, [evidenceWidgetCanvasEnabled, stats]);

  useEffect(() => {
    if (!dragging) return;

    const onMove = (ev: PointerEvent) => {
      if (!evidenceWidgetSticky) return;
      const x = Math.max(0, Math.round(ev.clientX - dragOffset.x));
      const y = Math.max(0, Math.round(ev.clientY - dragOffset.y));
      setEvidenceWidgetPosition({ x, y });
    };

    const onUp = () => setDragging(false);

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging, dragOffset.x, dragOffset.y, evidenceWidgetSticky, setEvidenceWidgetPosition]);

  if (!showEvidenceWidget) return null;

  // Hide widget on mobile (max-width: 640px) to prevent obstruction
  if (isMobile && evidenceWidgetSticky) {
    return null;
  }

  return (
    <div
      ref={rootRef}
      style={{
        position: evidenceWidgetSticky ? 'fixed' : 'absolute',
        left: evidenceWidgetPosition.x,
        top: evidenceWidgetPosition.y,
        zIndex: 120,
        width: isMobile ? 'min(280px, calc(100% - 16px))' : 'min(328px, calc(100% - 20px))',
        opacity: idle ? evidenceWidgetOpacityIdle : 0.97,
        transition: 'opacity 220ms ease',
        pointerEvents: 'auto',
      }}
      aria-label="Evidence widgets"
    >
      <div
        style={{
          border: '1px solid rgba(110, 255, 196, 0.28)',
          borderRadius: 12,
          background:
            'linear-gradient(160deg, rgba(5,14,20,0.96) 0%, rgba(7,11,22,0.98) 60%, rgba(16,12,30,0.96) 100%)',
          boxShadow: '0 16px 34px rgba(0,0,0,0.45)',
          overflow: 'hidden',
          backdropFilter: 'blur(8px)',
        }}
      >
        <div
          onPointerDown={(ev) => {
            if (!evidenceWidgetSticky) return;
            const rect = (ev.currentTarget as HTMLDivElement).getBoundingClientRect();
            setDragOffset({ x: ev.clientX - rect.left, y: ev.clientY - rect.top });
            setDragging(true);
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '8px 10px',
            background: 'rgba(26, 34, 52, 0.66)',
            borderBottom: '1px solid rgba(118, 179, 255, 0.22)',
            cursor: evidenceWidgetSticky ? 'grab' : 'default',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{
                color: '#8dd7ff',
                fontSize: 11,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                fontWeight: 700,
              }}
            >
              Evidence Widgets
            </span>
            <span style={{ fontSize: 10, color: '#b7d8f9' }}>{inferredIntent}</span>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              onClick={() => setPrefsOpen((v) => !v)}
              style={{
                background: 'transparent',
                border: '1px solid rgba(170,190,255,0.4)',
                color: '#cfe5ff',
                borderRadius: 8,
                fontSize: 10,
                padding: '2px 6px',
              }}
              title="Preferences (Alt+Shift+P)"
            >
              Prefs
            </button>
            <button
              onClick={() => setOpen((v) => !v)}
              style={{
                background: 'transparent',
                border: '1px solid rgba(170,190,255,0.4)',
                color: '#cfe5ff',
                borderRadius: 8,
                fontSize: 10,
                padding: '2px 6px',
              }}
              title="Collapse/Expand (Alt+Shift+W)"
            >
              {open ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        {prefsOpen && (
          <div
            style={{
              padding: 10,
              borderBottom: '1px solid rgba(158,170,198,0.2)',
              fontSize: 12,
              color: '#dbe9ff',
            }}
          >
            <div style={{ display: 'grid', gap: 8 }}>
              <label
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
              >
                Sticky
                <input
                  type="checkbox"
                  checked={evidenceWidgetSticky}
                  onChange={(e) => setEvidenceWidgetSticky(e.target.checked)}
                />
              </label>
              <label
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
              >
                Canvas Preview
                <input
                  type="checkbox"
                  checked={evidenceWidgetCanvasEnabled}
                  onChange={(e) => setEvidenceWidgetCanvasEnabled(e.target.checked)}
                />
              </label>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                Idle Opacity
                <input
                  type="range"
                  min={0.08}
                  max={0.8}
                  step={0.02}
                  value={evidenceWidgetOpacityIdle}
                  onChange={(e) => setEvidenceWidgetOpacityIdle(Number(e.target.value))}
                />
              </label>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  onClick={() => setEvidenceWidgetMode('context')}
                  style={{
                    border: '1px solid rgba(123,182,255,0.4)',
                    background:
                      evidenceWidgetMode === 'context' ? 'rgba(70,132,255,0.26)' : 'transparent',
                    color: '#cfe5ff',
                    borderRadius: 8,
                    fontSize: 10,
                    padding: '3px 8px',
                  }}
                >
                  Context (Alt+Shift+1)
                </button>
                <button
                  onClick={() => setEvidenceWidgetMode('evidence')}
                  style={{
                    border: '1px solid rgba(123,182,255,0.4)',
                    background:
                      evidenceWidgetMode === 'evidence' ? 'rgba(70,132,255,0.26)' : 'transparent',
                    color: '#cfe5ff',
                    borderRadius: 8,
                    fontSize: 10,
                    padding: '3px 8px',
                  }}
                >
                  Evidence (Alt+Shift+2)
                </button>
                <button
                  onClick={() => setEvidenceWidgetMode('routes')}
                  style={{
                    border: '1px solid rgba(123,182,255,0.4)',
                    background:
                      evidenceWidgetMode === 'routes' ? 'rgba(70,132,255,0.26)' : 'transparent',
                    color: '#cfe5ff',
                    borderRadius: 8,
                    fontSize: 10,
                    padding: '3px 8px',
                  }}
                >
                  Routes (Alt+Shift+3)
                </button>
              </div>
            </div>
          </div>
        )}

        {open && (
          <div style={{ padding: 10 }}>
            {evidenceWidgetCanvasEnabled && (
              <div
                style={{
                  border: '1px solid rgba(116,170,255,0.28)',
                  borderRadius: 8,
                  padding: 6,
                  marginBottom: 8,
                  background: 'rgba(4,10,20,0.72)',
                }}
              >
                <canvas
                  ref={canvasRef}
                  width={190}
                  height={78}
                  style={{ width: '100%', height: 78, borderRadius: 6, display: 'block' }}
                />
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 10,
                    color: '#a8c6e8',
                    marginTop: 6,
                  }}
                >
                  <span>confidence {stats.confidence}%</span>
                  <span>coverage {stats.coverage}%</span>
                  <span>urgency {stats.urgency}%</span>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {visibleRoutes.map((route) => (
                <Link
                  key={route.to}
                  to={route.to}
                  style={{
                    fontSize: 11,
                    color: '#cfe4ff',
                    textDecoration: 'none',
                    border: '1px solid rgba(148,185,255,0.34)',
                    borderRadius: 999,
                    padding: '4px 8px',
                    background: 'rgba(27,40,66,0.45)',
                  }}
                  title={`Open ${route.label}`}
                >
                  {route.label}
                </Link>
              ))}
            </div>

            <div style={{ marginTop: 8, fontSize: 10, color: '#9cb8d8', lineHeight: 1.5 }}>
              Shortcuts: Alt+Shift+E toggle, Alt+Shift+W open/close, Alt+Shift+P prefs,
              Alt+Shift+1/2/3 mode, Alt+Shift+Arrow keys move
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
