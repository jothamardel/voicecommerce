import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { HubOpsConsole } from './components/HubOpsConsole';
import { MarketplaceView } from './components/MarketplaceView';
import { OrderModal } from './components/OrderModal';
import { VoiceSimulatorDrawer } from './components/VoiceSimulatorDrawer';
import { formatNaira, shortId } from './format';
import type { HubState, Listing, Order, SimulatorLaunch } from './types';

type ViewMode = 'marketplace' | 'hub_ops';

interface Toast {
  id: number;
  message: string;
  tone: 'ok' | 'warn' | 'err';
}

const POLL_MS = 1500;

export function App() {
  const [view, setView] = useState<ViewMode>('marketplace');
  const [state, setState] = useState<HubState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedListing, setSelectedListing] = useState<Listing | null>(null);
  const [simulator, setSimulator] = useState<SimulatorLaunch | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const showToast = useCallback((message: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now();
    setToast({ id, message, tone });
    window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 5000);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const next = await api.getState();
      setState(next);
      setLoadError(null);
    } catch (err) {
      setLoadError((err as Error).message);
    }
  }, []);

  // Poll GET /api/state every 1.5s
  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const next = await api.getState();
        if (active) {
          setState(next);
          setLoadError(null);
        }
      } catch (err) {
        if (active) setLoadError((err as Error).message);
      }
    };
    poll();
    const timer = window.setInterval(poll, POLL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  function handleOrderPlaced(order: Order) {
    setSelectedListing(null);
    refresh();
    showToast(
      `Order #${shortId(order.id)} locked at ${formatNaira(order.totalPrice)}. Switch to Hub Ops to call the farmer & run QA.`,
      'ok',
    );
  }

  return (
    <div className="min-h-dvh flex flex-col bg-cream text-ink">
      {/* Top Mission-Control Bar */}
      <header className="sticky top-0 z-30 bg-canopy-deep text-cream border-b border-canopy-mid">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Emblem Brand Mark */}
          <div className="flex items-center gap-3 min-w-0">
            <div
              aria-hidden="true"
              className="h-9 w-9 rounded-xl bg-canopy border border-amber/40 flex items-center justify-center shrink-0"
            >
              <svg className="h-5 w-5 text-amber" viewBox="0 0 24 24" fill="none">
                <path
                  d="M4 12h2.5l2-5 3 10 2.5-7 1.5 2H20"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-display text-base font-extrabold tracking-tight text-cream">
                  VoiceCommerce
                </span>
                <span className="hidden md:inline-flex items-center rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber">
                  Jos Hub
                </span>
              </div>
              <p className="hidden sm:block text-[11px] text-cream/65 truncate">
                Voice-First Agricultural Marketplace
              </p>
            </div>
          </div>

          {/* Zero-Reload View Switcher */}
          <nav
            aria-label="Workspace view"
            className="flex items-center rounded-xl bg-canopy p-1 border border-white/10"
          >
            <button
              type="button"
              aria-current={view === 'marketplace' ? 'page' : undefined}
              onClick={() => setView('marketplace')}
              className={`rounded-lg px-3 sm:px-4 py-1.5 text-xs font-bold transition-all ${
                view === 'marketplace'
                  ? 'bg-cream text-canopy-deep shadow-xs'
                  : 'text-cream/80 hover:text-cream'
              }`}
            >
              Marketplace View
            </button>
            <button
              type="button"
              aria-current={view === 'hub_ops' ? 'page' : undefined}
              onClick={() => setView('hub_ops')}
              className={`rounded-lg px-3 sm:px-4 py-1.5 text-xs font-bold transition-all flex items-center gap-1.5 ${
                view === 'hub_ops'
                  ? 'bg-amber text-canopy-deep shadow-xs'
                  : 'text-cream/80 hover:text-cream'
              }`}
            >
              Hub Ops Console
              {state && state.metrics.awaitingQa > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums ${
                    view === 'hub_ops' ? 'bg-canopy-deep text-amber' : 'bg-amber text-canopy-deep'
                  }`}
                >
                  {state.metrics.awaitingQa}
                </span>
              )}
            </button>
          </nav>

          {/* Status & Voice Sim Button */}
          <div className="hidden md:flex items-center gap-2.5">
            {state && (
              <div className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[11px]">
                <span
                  className={`h-2 w-2 rounded-full ${
                    state.config.twilioLive ? 'bg-emerald-400' : 'bg-amber'
                  }`}
                />
                <span className="text-cream/85 font-medium">
                  {state.config.twilioLive ? 'Twilio Live' : 'Sim Mode'}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() =>
                setSimulator((curr) =>
                  curr ? null : { mode: 'inbound', title: 'Inbound Voice Hotline Simulator' },
                )
              }
              className="rounded-lg border border-amber/40 bg-amber/15 px-3 py-1.5 text-xs font-bold text-amber transition-colors hover:bg-amber/25"
            >
              {simulator ? 'Close Sim' : 'Voice Sim'}
            </button>
          </div>
        </div>
      </header>

      {/* Polite status banner */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`border-b px-4 py-2.5 text-center text-xs font-semibold ${
            toast.tone === 'err'
              ? 'bg-alert text-white border-alert'
              : toast.tone === 'warn'
                ? 'bg-amber-soft text-amber-deep border-amber/40'
                : 'bg-canopy-tint text-canopy-deep border-canopy/20'
          }`}
        >
          {toast.message}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-6 py-6 sm:py-8">
        {loadError && !state ? (
          <div className="rounded-2xl border border-alert/30 bg-paper p-8 text-center space-y-3">
            <h1 className="text-lg font-bold text-alert">Unable to reach VoiceCommerce API</h1>
            <p className="text-xs text-muted">{loadError}</p>
            <button
              type="button"
              onClick={refresh}
              className="rounded-lg bg-canopy px-4 py-2 text-xs font-bold text-cream"
            >
              Retry Connection
            </button>
          </div>
        ) : !state ? (
          <div className="py-16 text-center text-sm text-muted">Syncing with VoiceCommerce Center, Jos…</div>
        ) : view === 'marketplace' ? (
          <MarketplaceView
            state={state}
            onSelectListing={setSelectedListing}
            onOpenSimulator={setSimulator}
            onJumpToOps={() => setView('hub_ops')}
          />
        ) : (
          <HubOpsConsole
            state={state}
            onRefresh={refresh}
            onOpenSimulator={setSimulator}
            onToast={showToast}
          />
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-rule bg-paper/70 py-4 text-center text-[11px] text-muted">
        VoiceCommerce · Twilio Voice AI Hackathon (Track 1) · Central Hub: VoiceCommerce Center, Jos · Live 1.5s sync
      </footer>

      {/* Native <dialog> Upfront Price Lock Modal */}
      <OrderModal
        listing={selectedListing}
        routes={state?.routes ?? []}
        onClose={() => setSelectedListing(null)}
        onOrderPlaced={handleOrderPlaced}
      />

      {/* Dockable Non-Modal Voice Agent Simulator */}
      <VoiceSimulatorDrawer
        launch={simulator}
        state={state}
        onClose={() => setSimulator(null)}
        onStateMutated={refresh}
      />
    </div>
  );
}
