import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { HubOpsConsole } from './components/HubOpsConsole';
import { MarketplaceView } from './components/MarketplaceView';
import { MyOrdersView } from './components/MyOrdersView';
import { OrderModal } from './components/OrderModal';
import { PhoneLoginModal } from './components/PhoneLoginModal';
import { VoiceSimulatorDrawer } from './components/VoiceSimulatorDrawer';
import { formatDisplayPhone, formatNaira, shortId } from './format';
import type { HubState, Order, OrderDraft, PhoneAccount, SimulatorLaunch } from './types';

type ViewMode = 'market' | 'orders' | 'hub_ops';

interface Toast {
  id: number;
  message: string;
  tone: 'ok' | 'warn' | 'err';
  actionLabel?: string;
  onAction?: () => void;
}

const POLL_MS = 1500;
const STORAGE_KEY = 'vc_user_phone';

export function App() {
  const [view, setView] = useState<ViewMode>('market');
  const [state, setState] = useState<HubState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [savedPhone, setSavedPhone] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(STORAGE_KEY) || null;
    } catch {
      return null;
    }
  });
  const [account, setAccount] = useState<PhoneAccount | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);

  const [orderDraft, setOrderDraft] = useState<OrderDraft | null>(null);
  const [simulator, setSimulator] = useState<SimulatorLaunch | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const showToast = useCallback(
    (message: string, tone: Toast['tone'] = 'ok', action?: { label: string; onClick: () => void }) => {
      const id = Date.now();
      setToast({ id, message, tone, actionLabel: action?.label, onAction: action?.onClick });
      window.setTimeout(() => {
        setToast((curr) => (curr?.id === id ? null : curr));
      }, 5500);
    },
    [],
  );

  const persistPhone = useCallback((phone: string | null) => {
    setSavedPhone(phone);
    try {
      if (phone) window.localStorage.setItem(STORAGE_KEY, phone);
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore storage quota/privacy mode errors
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [nextState, nextAccount] = await Promise.all([
        api.getState(),
        savedPhone ? api.getAccount(savedPhone).catch(() => null) : Promise.resolve(null),
      ]);
      setState(nextState);
      if (savedPhone && nextAccount) setAccount(nextAccount);
      setLoadError(null);
    } catch (err) {
      setLoadError((err as Error).message);
    }
  }, [savedPhone]);

  // Poll live state (and signed-in user's order tracker) every 1.5s
  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const [nextState, nextAccount] = await Promise.all([
          api.getState(),
          savedPhone ? api.getAccount(savedPhone).catch(() => null) : Promise.resolve(null),
        ]);
        if (!active) return;
        setState(nextState);
        if (savedPhone && nextAccount) setAccount(nextAccount);
        setLoadError(null);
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
  }, [savedPhone]);

  function handleSignedIn(nextAccount: PhoneAccount) {
    persistPhone(nextAccount.phone);
    setAccount(nextAccount);
    setLoginOpen(false);
    setView('orders');
    showToast(
      nextAccount.summary.totalOrders > 0
        ? `Signed in as ${nextAccount.displayName ?? formatDisplayPhone(nextAccount.phone)} · ${nextAccount.summary.totalOrders} order${nextAccount.summary.totalOrders === 1 ? '' : 's'} found.`
        : `Signed in with ${formatDisplayPhone(nextAccount.phone)}.`,
      'ok',
    );
  }

  function handleSignOut() {
    persistPhone(null);
    setAccount(null);
    showToast('Signed out.', 'ok');
  }

  async function handleOrderPlaced(order: Order) {
    setOrderDraft(null);
    // Automatically sign the buyer into the phone number they ordered with so tracking is instant
    persistPhone(order.buyerPhone);
    try {
      const updatedAccount = await api.getAccount(order.buyerPhone);
      setAccount(updatedAccount);
    } catch {
      // background poll will pick it up
    }
    refresh();
    showToast(
      `Order #${shortId(order.id)} confirmed at ${formatNaira(order.totalPrice)}.`,
      'ok',
      { label: 'Track Order →', onClick: () => setView('orders') },
    );
  }

  const activeOrderCount = account?.summary.activeOrders ?? 0;

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-ink">
      {/* Clean Storefront Header */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-canopy/8">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Brand */}
          <button
            type="button"
            onClick={() => setView('market')}
            className="flex items-center gap-2.5 text-left group shrink-0"
          >
            <span
              aria-hidden="true"
              className="h-9 w-9 rounded-xl bg-canopy flex items-center justify-center shadow-xs transition-transform group-hover:scale-[1.03]"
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
            </span>
            <span className="leading-tight">
              <span className="block font-display text-base font-extrabold tracking-tight text-canopy-deep">
                VoiceCommerce
              </span>
              <span className="hidden sm:block text-[11px] font-medium text-muted">
                VoiceCommerce Center, Jos
              </span>
            </span>
          </button>

          {/* Customer Navigation */}
          <nav aria-label="Primary navigation" className="flex items-center gap-1">
            <button
              type="button"
              aria-current={view === 'market' ? 'page' : undefined}
              onClick={() => setView('market')}
              className={`rounded-full px-3.5 sm:px-4 py-1.5 text-xs sm:text-sm font-semibold transition-colors ${
                view === 'market'
                  ? 'bg-canopy-tint text-canopy-deep'
                  : 'text-muted hover:text-ink hover:bg-cream/60'
              }`}
            >
              Market
            </button>
            <button
              type="button"
              aria-current={view === 'orders' ? 'page' : undefined}
              onClick={() => setView('orders')}
              className={`rounded-full px-3.5 sm:px-4 py-1.5 text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-1.5 ${
                view === 'orders'
                  ? 'bg-canopy-tint text-canopy-deep'
                  : 'text-muted hover:text-ink hover:bg-cream/60'
              }`}
            >
              My Orders
              {activeOrderCount > 0 && (
                <span className="rounded-full bg-canopy px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white leading-none">
                  {activeOrderCount}
                </span>
              )}
            </button>
          </nav>

          {/* Right Controls: Phone Account + Quiet Voice & Hub Staff */}
          <div className="flex items-center gap-2">
            {account ? (
              <button
                type="button"
                onClick={() => setView('orders')}
                title="View your orders & account"
                className="inline-flex items-center gap-2 rounded-full border border-canopy/15 bg-canvas px-3 py-1.5 text-xs font-semibold text-canopy-deep transition-colors hover:border-canopy/35"
              >
                <span className="h-5 w-5 rounded-full bg-canopy text-white text-[10px] font-bold flex items-center justify-center">
                  {(account.displayName?.[0] ?? 'U').toUpperCase()}
                </span>
                <span className="hidden sm:inline max-w-[8.5rem] truncate">
                  {account.displayName ?? formatDisplayPhone(account.phone)}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setLoginOpen(true)}
                className="rounded-full bg-canopy px-3.5 sm:px-4 py-1.5 text-xs font-bold text-white transition-colors hover:bg-canopy-mid"
              >
                Sign In
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                setSimulator((curr) =>
                  curr ? null : { mode: 'inbound', title: 'VoiceCommerce Phone Assistant' },
                )
              }
              title="Order or list produce by voice"
              className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-canopy/12 bg-white px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-canopy/30 hover:bg-cream/50"
            >
              <svg className="h-3.5 w-3.5 text-canopy" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                <path d="M2 3.5A1.5 1.5 0 013.5 2h1.148a1.5 1.5 0 011.465 1.175l.716 3.223a1.5 1.5 0 01-1.052 1.767l-.933.267c-.41.117-.643.555-.48.95a11.542 11.542 0 006.254 6.254c.395.163.833-.07.95-.48l.267-.933a1.5 1.5 0 011.767-1.052l3.223.716A1.5 1.5 0 0118 15.352V16.5a1.5 1.5 0 01-1.5 1.5H15c-1.149 0-2.263-.15-3.326-.43A13.022 13.022 0 012.43 8.326 13.019 13.019 0 012 5V3.5z" />
              </svg>
              Voice
            </button>

            <span aria-hidden="true" className="hidden sm:block h-4 w-px bg-rule" />

            <button
              type="button"
              aria-current={view === 'hub_ops' ? 'page' : undefined}
              onClick={() => setView((v) => (v === 'hub_ops' ? 'market' : 'hub_ops'))}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                view === 'hub_ops'
                  ? 'bg-canopy-deep text-amber'
                  : 'text-muted hover:text-ink hover:bg-cream/70'
              }`}
            >
              Hub Ops
              {state && state.metrics.awaitingQa > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none ${
                    view === 'hub_ops' ? 'bg-amber text-canopy-deep' : 'bg-amber-soft text-amber-deep'
                  }`}
                >
                  {state.metrics.awaitingQa}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Subtle Polite Toast Banner */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`border-b px-4 py-2.5 text-center text-xs font-semibold flex items-center justify-center gap-3 ${
            toast.tone === 'err'
              ? 'bg-alert text-white border-alert'
              : toast.tone === 'warn'
                ? 'bg-amber-soft text-amber-deep border-amber/30'
                : 'bg-canopy-tint text-canopy-deep border-canopy/15'
          }`}
        >
          <span>{toast.message}</span>
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              onClick={() => {
                toast.onAction?.();
                setToast(null);
              }}
              className="rounded-full bg-canopy px-3 py-0.5 text-[11px] font-bold text-white hover:bg-canopy-mid"
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      )}

      {/* Main Page Container */}
      <main className={`flex-1 mx-auto w-full px-4 sm:px-6 py-8 sm:py-10 ${view === 'hub_ops' ? 'max-w-7xl' : 'max-w-6xl'}`}>
        {loadError && !state ? (
          <div className="vc-card rounded-3xl p-10 text-center space-y-3 max-w-md mx-auto">
            <h1 className="text-lg font-bold text-alert">Unable to reach VoiceCommerce</h1>
            <p className="text-xs text-muted">{loadError}</p>
            <button
              type="button"
              onClick={refresh}
              className="rounded-xl bg-canopy px-4 py-2 text-xs font-bold text-white"
            >
              Retry Connection
            </button>
          </div>
        ) : !state ? (
          <div className="py-20 text-center text-sm text-muted">Loading fresh harvests from Jos Hub…</div>
        ) : view === 'market' ? (
          <MarketplaceView
            state={state}
            signedInPhone={savedPhone}
            onOrderDraft={setOrderDraft}
            onOpenVoice={setSimulator}
            onOpenTrackOrders={() => setView('orders')}
          />
        ) : view === 'orders' ? (
          <MyOrdersView
            account={account}
            onSignedIn={handleSignedIn}
            onSignOut={handleSignOut}
            onSwitchPhone={() => setLoginOpen(true)}
            onBrowseMarket={() => setView('market')}
            onReorder={(draft) => setOrderDraft(draft)}
          />
        ) : (
          <HubOpsConsole
            state={state}
            onRefresh={refresh}
            onOpenSimulator={setSimulator}
            onToast={(m, t) => showToast(m, t)}
          />
        )}
      </main>

      {/* Clean Minimal Footer */}
      <footer className="border-t border-rule/80 bg-white/60 py-5">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
          <span>VoiceCommerce · VoiceCommerce Center, Jos · Plateau State</span>
          <div className="flex items-center gap-4">
            <button type="button" onClick={() => setView('market')} className="hover:text-ink">
              Marketplace
            </button>
            <button type="button" onClick={() => setView('orders')} className="hover:text-ink">
              Track Orders
            </button>
            <button type="button" onClick={() => setView('hub_ops')} className="hover:text-ink">
              Hub Staff Console
            </button>
          </div>
        </div>
      </footer>

      {/* Checkout Dialog */}
      <OrderModal
        draft={orderDraft}
        routes={state?.routes ?? []}
        defaultBuyerName={account?.displayName}
        defaultBuyerPhone={account?.phone}
        onClose={() => setOrderDraft(null)}
        onOrderPlaced={handleOrderPlaced}
      />

      {/* Passwordless Phone Login Dialog */}
      <PhoneLoginModal
        open={loginOpen}
        initialPhone={savedPhone}
        onClose={() => setLoginOpen(false)}
        onSignedIn={handleSignedIn}
      />

      {/* Dockable Voice Assistant Simulator */}
      <VoiceSimulatorDrawer
        launch={simulator}
        state={state}
        onClose={() => setSimulator(null)}
        onStateMutated={refresh}
      />
    </div>
  );
}
